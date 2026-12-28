/**
 * kiln-auth — the one tiny server Kiln needs.
 *
 * What it does:
 *   1. One-time setup: registers Kiln as a GitHub App via the manifest flow
 *      (you click one button; credentials land in KV automatically).
 *   2. GitHub App OAuth for admins (single-repo scope, 8-hour expiring tokens,
 *      refresh tokens held server-side in KV — never shipped to the browser).
 *   3. Invited editors & members: the owner adds people by email in People &
 *      access; they sign in with Google and commit through the /gh/* proxy using
 *      the App's installation token, scoped to the paths granted to them. No
 *      GitHub account needed.
 *
 * Routes:
 *   GET  /setup            one-time GitHub App registration page
 *   GET  /setup/callback   manifest conversion (GitHub redirects here)
 *   GET  /setup/status     {configured, slug, app_id}
 *   GET  /auth/login       ?origin=&return_to=[&repo=&keep=server] → GitHub authorize
 *   GET  /auth/callback    code+state → tokens → redirect w/ #fragment
 *                          (keep=server: #kiln-owner=<session>; without it, the old #kiln-token)
 *   GET  /auth/session     X-Kiln-Session → {ok, role:'owner', login, repo, exp} or 401
 *   POST /auth/adopt       {token, sid?, repo} → an owner session for an owner signed in the old way
 *   POST /auth/refresh     {sid} → fresh access token (the old way, for older editor files)
 *   POST /auth/logout      X-Kiln-Session (owner session) and/or {sid}
 *   GET/POST /admin/people People allowlist (push-verified): add/remove editors & members
 *   GET/POST /admin/api-tokens  scoped API tokens (push-verified); POST /admin/api-tokens/revoke; the dashboard's are in cloud.js
 *   GET  /google/login     ?origin=&return_to=&repo= → Google authorize (invited people)
 *   POST /google/claim     {code} → member session exchange
 *   GET  /email/login      ?origin=&return_to=&repo= → the page that asks an invited person for their address
 *   POST /email/login      → a sign-in link and code sent to an address on the site's list
 *   GET  /email/open       ?t= → the page the emailed link opens, with a Sign in button (for a link that
 *                           confirms an address, address.js, a Confirm button: that link signs nobody in)
 *   POST /email/open, /email/code → the sign-in, by the link or by the code
 *   POST /members/check    {sid, origin} → is this member sign-in still on the list
 *   POST /members/pass     {repo} → for the owner or an editor signed in at the site: the one-time code a member gets
 *   ANY  /gh/*             session + path-scoped GitHub API proxy (editors)
 *   GET  /api/v1/pages     list editable pages            (Bearer API token)
 *   GET  /api/v1/fields    read a page's fields as JSON   (Bearer API token)
 *   PATCH /api/v1/edits    apply field edits → one commit (Bearer API token)
 *   GET  /comments         ?repo=&path= → a page's comment threads
 *   GET  /comments/counts  ?repo= → open-thread count per page (badge)
 *   POST /comments         new thread ({path,text,anchor?}) or reply ({path,thread,text})
 *   POST /comments/resolve {path,thread,resolved} → resolve / reopen
 *   POST /comments/delete  {path,thread} → delete a thread (admin only)
 *   GET  /suggestions      ?repo= → suggestions (admins: all; editors: their own)
 *   POST /suggestions      editor submits {path,edits,note?,branch?,baseSha?}
 *   POST /suggestions/decide {id,approve,note?,seen?} → approve (server-side merge) / decline (admin only);
 *                          409 `changed` when the page's words are no longer the ones the suggestion was made over
 *   POST /ai/assist        scoped BYO-key AI: revise text / alt text / template fill
 *                          (needs the AI_API_KEY secret; editors need the 'ai' feature)
 *   GET  /healthz          capability handshake: {ok, modes, adapters, version}
 *   POST /source/commit    source mode: typed edits → one commit on a content file
 *   POST /source/read      source mode: what one field of a content file holds now (a Markdown body, before it is edited)
 *   POST /source/revert    source mode: restore a file to its content at a given sha
 *                          (both also take { files: [...] }: several content files as one commit)
 *   POST /source/duplicate source mode: copy a content file to a free -copy sibling
 *   POST /source/create    source mode: a new entry from its fields, or a copy of one; never over a file that is there
 *   POST /source/remove    source mode: an entry's file deleted in one commit (revert to its parent brings it back)
 *   POST /source/fields    source mode: an entry's top-level fields and text, now or at a commit
 *   POST /source/history   source mode: the commits that changed one content file
 *
 * KV (binding: KILN):
 *   app:creds   {app_id, slug, client_id, client_secret, pk8}
 *   state:<n>   OAuth state nonce            (TTL 10 min)
 *   sid:<id>    {refresh_token}              (TTL 180 days, rotated; the old way)
 *   osess:<id>  {v,token,token_exp,refresh_token,login,uid,repo,rid,origin,created}
 *               an owner's GitHub sign-in, kept here (TTL 180 days from created); see "Owner sessions"
 *   people:<repo> [{email,name,role,days,paths?}]  editor/member allowlist
 *   rid:<id>      {id,name,was?,at,from?,moved?}  a repository by its GitHub id: the name its data is
 *                 filed under, and (from) the names a move is still bringing data from
 *   rname:<repo>  {id,at}            which repository a name is (lowercased); see "Repository identity"
 *   rsee:<repo>   {id,name}          GitHub's last answer for a name  (TTL 10 min)
 *   rmove:<id>    {id,to,at,done,cursor?}  how far an unfinished move has got; gone when it is done
 *   msess:<sid>   {repo,email,origin,rid?,pass?,os?}  a member's sign-in on a site, so removal can end it; pass: it is
 *                 the owner's or an editor's, let in with the sign-in they edit with (os: the owner's, ends with it)
 *   esess:<id>  {repo,name,role,email,paths,rid?}  (TTL = person.days; rid = the id of the repository it is for)
 *   atok:<sha>  {id,repo,name,paths,keys,kind?,readonly,created,exp,rid?}  API token, keyed by SHA-256(secret)  (TTL = days);
 *               kind: read, suggest or publish; one made before kinds has none (tokenKind)
 *   itok:<repo> cached installation token    (TTL 50 min)
 *   ebuild:<repo> {build,at}  the editor build a site's signed-in editors last said they run (KLR-18)
 *   cmt:<repo>:<encodeURIComponent(page)>:<threadId>  comment thread
 *               {id,page,status,anchor,created,resolved,messages}  (no TTL — kept until deleted)
 *   sug:<repo>:<12hex>  suggestion {id,page,by,email,ts,note,edits:[{key,html}|{key,attr,value}],
 *               branch|null,baseSha|null,status:'open'|'approved'|'declined',
 *               decided:{by,ts,note?}|null,commit:{sha,url}|null}  (no TTL — the review trail persists).
 *               While it waits each edit also has `was`, the words it replaces (field-words.js).
 *               One an API token made has assistant:{id,name} (the token's) and no email, its id
 *               starts with the token's first four letters, and it goes 30 days after it is decided
 *   carry:<repo>  {to,branch,was,at}  a kept site has moved to its owner's repository `to`, and what waited on it is
 *               still being filed under that name; gone when it all is (carryOver)
 *   cron:next   {at,listed}  a self-hosted copy only, written by the five-minute run: when it next has a
 *               scheduled publish or a repository move to look at (at null: none); see "The five-minute run, kept light"
 *   cron:note:0..3  {at,wrote}  a self-hosted copy only, written when a publish is scheduled or a move begins
 *
 * Env vars: ALLOWED_ORIGINS — comma-separated site origins allowed to use auth.
 */

const GH = 'https://api.github.com';
const UA = 'kiln-auth-worker';
// Reported by /healthz for the editor's capability handshake (§13). Keep in
// step with package.json "version" when cutting a release.
const WORKER_VERSION = '0.22.10';

import { runAutoNotes, stopNotesPage, stopNotes } from './auto-notes.js';
import { autoNotesMode } from './engage.js';
import { askForToken } from './github-token.js';
import { autoNotesPeople, githubCodeForToken } from './cloud.js';
import { startedHere, signInOver, STARTED_ELSEWHERE } from './signin-trouble.js';
import { handleCloud, knownToTheDashboard, selfOrigin, googleDashboardSignIn, emailDashboardSignIn, wayBrought, keptOwnerAtSite, keptOwnerAddress, expireStaleTrials, cloudSiteForOrigin, cloudOriginStanding, repoPlanEnded, userCanPush, userPushAnswer, ghWithNewToken, siteHasAccess, hostingDownAt, hostingEndReason, hostingEndedNote, membersClosedNote, noticeEndingHosting, sweepDomains, sweepForwards, markPrepared, markFirstPass } from './cloud.js';
import { dailyCheckOn, runDailySiteChecks } from './daily-check.js';
import { totalsOn } from './daily-totals.js';
import { keepStripeFeesFresh } from './four-numbers.js';
import { securityOn, noteSecurity, pruneSecurityLog } from './security-log.js';
import { problemsOn, noteProblem, notePublishFailed, pruneProblems, refusedAfterRetries, refusedAtDoor } from './problems.js';
import { featuresOn, noteFeature, pruneFeatureUse } from './feature-use.js';
import { visitsOn, takeVisit, pruneVisits } from './visits.js';
import { noteEditorDay, pruneEditorDays } from './editor-days.js';
import { alertsOn, alertSecurity, alertPublishes, alertTest } from './alerts.js';
import { ownerAlertsOn, morningSummary, alertSignInMail, alertNewAddresses } from './owner-alerts.js';
import { handleGithubWebhook, sweepHosting, publishOwed, previewDecided } from './hosted.js';
import { VIA_KILN } from './prepare.js';
import { inKeepOrg, keepsReady, keptStands } from './keeps.js';
import { liveAccount } from './joins.js';
import { bringOn } from './bring.js';
import { waitsForOwner, waitingDone, waitingMoved, sendWaiting, pruneWaiting, suggestionItem, commentItem, ownPath } from './waiting-notices.js';
import { sweepBrings, sweepRegistrations, sweepRenewals, notePublish, sendCardFailedNotes, writeDailyTotals } from './cloud.js';
import { billingOn, keepPricesFresh } from './billing.js';
import { customerMailOn, sendMail, mailAddress, signInLinkMail } from './mail.js';
import { EMAIL_LINKS_PER_DAY, addressLinkOpen, confirmAddress, addressPages, prunePendingAddresses } from './address.js';
import { addressConfirmOn, usageReceiverOn, prospectsOn, cardFailedNoteOn } from './engage.js';
import { readPing, receivePing, runPublicNumbers, prunePings, weeklyPing, PING_MAX_BYTES } from './usage.js';
import { giveBack, pruneGates, take } from './gates.js';
import { STATIC_SITES, siteAnswersFor } from './whose-address.js';
import { putSchedule, schedulesNoted, scheduleOf, inTurns, stillMayPush, listedByName, SCHEDULES_A_SITE, SCHEDULES_A_RUN, SITES_A_RUN } from './schedules.js';
import { connectionGroup, connectionHash, prospectsAsk, pruneProspects, sendWaitingProspects } from './prospects.js';
import { formsPublic, pruneForms, formsOnlyHost, formsEditor, formsForOwner } from './forms.js';
import { readBodyCapped, readBytesCapped } from './body.js';   // the body read with a cap on its size (also forms.js)
import { lookPage } from './page-look.js';
import { githubTrouble, googleTrouble, troubleBody, troubleLog, githubSilent, GITHUB_DID_NOT_ANSWER, STALE_SIGN_IN, HALF_A_SIGN_IN, UNCONFIRMED_GOOGLE } from './signin-trouble.js';
import { applyEdits, indexHtml, readValues, pageFileCandidates, safeUrl, wordsUnder } from '../src/engine.js';
import { changedUnderRev, changedSinceSuggested, forgetWords, isRev, rememberWords, revOf, revsAfter } from './field-words.js';
import { addedBuildTag, checkDocumentWrite, checkNewPageWrite, namesScripts, scriptThere, scriptThereOrIn, madeFrom, templatePathsFor, checkFragment, checkFragmentOver, checkFragmentWrite, isHtmlPath } from './sanitize-guard.js';
import { afterMoves, unfinishedMoves } from './own-moved.js';
import { hostingOn } from './hosting.js';
import { keyInScope, hasSectionLimit, checkSectionWrite, strictUtf8FromB64, scheduledKeyRefusal, SECTION_REFUSALS } from './section-scope.js';
import { adapterIds, getAdapter } from '../src/adapters/index.js';
import { sameCode } from '../src/adapters/astro.js';
import { addsMdxMarks } from '../src/adapters/markdown.js';
import { isWordsFile } from '../src/adapters/words-file.js';
import { parsePointer } from '../src/adapters/pointer.js';
import { changesBuild, BUILD_SETTING_REFUSED, BUILD_TAG_REFUSED, MDX_CODE_REFUSED, sourceModeRefusal, validateSourceRequest, refuseSourcePath, typedEditProblems, changedSinceRead, markdownProblems, picturesToCheck, duplicateCandidates, entryRequest, ENTRY_EXISTS, SOURCE_FILE_GONE, validateSourceSet, validateRevertSet, planSourceSet, SET_HEAD_MOVED, SET_NOTHING_APPLIED, wordsPutBack, WORDS_FILE_STAYS, sourcePathSensitive, appPlaces, componentsOf, bringsPicture, readsWords, namesAddress } from './source.js';
import { emailIn } from './replies-in.js';
import { isSitemapPath, addsOnly } from '../src/sitemap.js';
import { saysOfItself } from '../src/editor/site-map.js';
import { isOwnPage } from '../src/editor/new-from-site.js';
import { carryAlong } from './page-moved.js';
import { uploadProblem, editorFileKind, isUploadKind, base64Bytes, base64Head, UPLOAD_MAX_BYTES, FILE_MESSAGES } from '../src/file-policy.js';
import { tangled } from '../src/page-tags.js';

// One running copy of this service answers for many sites, and in JavaScript a name in somebody's file, `__proto__`, can
// reach the one object all others take their missing properties from. No reader here lets it (test/hostile-names.test.js);
// with this, one that ever did would find an ordinary name there. Nothing in the service uses it.
delete Object.prototype.__proto__;

// UTF-8-safe base64 (GitHub content is base64; edits re-applied at cron time).
function utf8FromB64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
// An editor's page is judged as UTF-8 text, so it has to be that: a browser reads
// a file with another encoding's mark (UTF-16) as another page than the one checked.
const NOT_UTF8 = { error: 'This page’s file is not saved as plain UTF-8 text, so we cannot check it. Save it as UTF-8, or ask the site owner to make this change.', code: 'not_utf8' };
function b64FromUtf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// The trigger that fires every minute (wrangler.toml), beside the one that fires every five.
// Not exported: the Workers runtime refuses a worker whose main file exports anything but functions.
const EVERY_MINUTE = '* * * * *';

export default {
  async scheduled(event, env) {
    // The every-minute trigger does two things. A change to a hosted site that
    // could not go up with the copy that was running is copied now (hosted.js
    // publishOwed); one copy of a site runs at a time, whichever trigger asks.
    // And it looks whether an inbox that a
    // forwarded email address waits for has pressed the button in Cloudflare's
    // email. A person presses it and writes to the new address straight away,
    // and until the rule is made that mail bounces. On the minutes the
    // five-minute trigger runs too, that one looks, so the two never meet.
    if (event?.cron === EVERY_MINUTE) {
      if (hostingOn(env)) await cronJob('hosting_owed', () => publishOwed(env, { installationToken, hasAccess: siteHasAccess }));
      if (new Date(Number(event.scheduledTime) || Date.now()).getUTCMinutes() % 5 === 0) return;
      await cronJob('forwards', () => sweepForwards(env));
      return;
    }
    // Each job on its own: one failing must not stop the other, and a failure
    // must leave a line someone can find (Workers Logs, when observability is on).
    // A copy someone runs themselves lists its scheduled publishes and moves only
    // when cron:next or a schedule's note says something waits, and once an hour
    // to be sure (see "The five-minute run, kept light"). Kiln Cloud lists them every run.
    const light = kvKeptLight(env);
    const hourly = new Date(Number(event?.scheduledTime) || Date.now()).getUTCMinutes() < 5;
    const began = Date.now();
    const waits = light ? await readCronWaits(env) : null;
    const look = !light || hourly || cronHasWork(waits, began);
    // Before the schedules: one of a site that has just moved to its owner's repository is filed under its new name first.
    if (env.kiln_cloud) await cronJob('carry', () => continueCarries(env));
    const sched = look ? await cronJob('schedules', () => runDueSchedules(env)) : null;
    await cronJob('trials', () => expireStaleTrials(env));
    // After the schedules: that pass is what files scheduled publishes under a
    // repository's new name, and a move can only finish once it has.
    const moves = look ? await cronJob('moves', () => continueMoves(env)) : 0;
    if (light && look) await settleCronNext(env, { sched, moves, began, waits });
    // The copy of the prices the dashboard is told (billing.js): read again from Stripe once it is an hour old,
    // so /cloud/me has no price only when Stripe cannot be read. Nothing is read where billing is off.
    if (billingOn(env)) await cronJob('prices', () => keepPricesFresh(env));
    // Hosted sites: finish a copy that could not be made at once, and notice a
    // repository that moved without a notice from GitHub (hosted.js). Before
    // that, the owner of a paid site whose plan has ended is told when the site
    // comes down (cloud.js); that never throws, so it cannot stop the sweep.
    await cronJob('hosting', async () => {
      await noticeEndingHosting(env);
      // A hosted site's own domain: made live once its name servers have changed, reminded, put away (cloud.js). It never throws either.
      await sweepDomains(env);
      // A name Kiln registered for a site on the yearly hosting plan: looked at until Cloudflare has said how it went, then put on the site (register.js). It registers nothing and never throws.
      await sweepRegistrations(env);
      // Such a name later on: renewal follows the plan, its owner is reminded before it runs out, and the operator hears of one that ran out or may leave (register.js). It registers nothing and never throws.
      await sweepRenewals(env);
      // A forwarded email address at such a domain: switched on once its inbox has confirmed, reminded, given up on (cloud.js). It never throws either.
      await sweepForwards(env);
      // A site being brought in whose copying job is over at GitHub without a word, or has said nothing for half an hour: given up on, its owner and the operator told (bring.js). It never throws either.
      await sweepBrings(env, { pkcs1: (pem) => bufToB64(pkcs1PemToPkcs8Der(pem)) });
      return sweepHosting(env, { installationToken, hasAccess: siteHasAccess, endReason: hostingEndReason,
        endsAt: (site) => hostingDownAt(env, site, { deployed: !!site.deployed_at }), ended: (site, reason, domain) => hostingEndedNote(env, site, reason, domain), closed: (site) => membersClosedNote(env, site),
        care: { prepared: (id, sha) => markPrepared(env, id, sha, 'kiln'), firstPass: (id, sha) => markFirstPass(env, id, sha, 'kiln') } });
    });
    // A site that moved to its own host (own-moved.js): its temporary address keeps the copy for 7 days, then sends
    // visitors to the new address for 30, then comes down. It reads only moves that are done, so a site that has not
    // moved is never looked at, and it runs wherever Kiln hosts sites, whatever OWN_HOST_MOVE says, so a site that moved still comes down if the
    // switch is turned off later. One site's failure never stops the others, and it never throws.
    // After the move, and (S3b) the unfinished move: one job, each part never throws.
    if (hostingOn(env)) await cronJob('own_moved', async () => ({ ...(await afterMoves(env, { hasAccess: siteHasAccess })), waiting: await unfinishedMoves(env, { hasAccess: siteHasAccess }) }));
    // The daily site check (daily-check.js): a few sites a run, each once a day. It is not called while SITE_CHECK_DAILY is off.
    if (dailyCheckOn(env)) await cronJob('sitechecks', () => runDailySiteChecks(env));
    // Daily totals (daily-totals.js): one line a day for the whole of Kiln, by the first run after midnight
    // Eastern; later runs that day write nothing. It is not called while DAILY_TOTALS is off.
    if (totalsOn(env)) await cronJob('totals', () => writeDailyTotals(env));
    // The public npm and GitHub numbers (usage.js), each source once a day from 08:00 UTC. It is not called while
    // USAGE_RECEIVER is off.
    if (usageReceiverOn(env)) await cronJob('public_numbers', () => runPublicNumbers(env));
    // A copy of the service someone runs themselves tells Kiln, once a week, its version and rough counts in
    // buckets (usage.js weeklyPing). Never Kiln's own service (it has the database), never while USAGE_PINGS is off.
    if (!env.kiln_cloud) await cronJob('usage_weekly', () => weeklyPing(env, { version: WORKER_VERSION }));
    // The security log (security-log.js): rows older than 90 days go. It is not called while SECURITY_LOG is off.
    if (securityOn(env)) await cronJob('security', () => pruneSecurityLog(env));
    // The operator's alerts from that log (alerts.js): a burst of refusals, or a reach into another account, in
    // the last hour. It is not called while ALERTS or SECURITY_LOG is off.
    if (alertsOn(env) && securityOn(env)) await cronJob('alerts', () => alertSecurity(env));
    // The operator's test of the alerts, when asked for by hand with a key in the store (alerts.js alertTest).
    if (alertsOn(env)) await cronJob('alert_test', () => alertTest(env));
    // The problem tally (problems.js): rows older than 400 days, and those of sites no longer on Kiln, go. It is
    // not called while PROBLEM_TALLY is off.
    if (problemsOn(env)) await cronJob('problems', () => pruneProblems(env));
    // Feature use (feature-use.js): weeks older than 400 days, and the rows of sites no longer on Kiln, go. It is
    // not called while FEATURE_USE is off.
    if (featuresOn(env)) await cronJob('features', () => pruneFeatureUse(env));
    if (visitsOn(env)) await cronJob('visits', () => pruneVisits(env));
    // The days a site's editor was opened (editor-days.js): days older than 400 days, and those of sites no longer
    // on Kiln, go. It runs wherever there is a database, also after EDITOR_DAYS was turned off again, so that
    // nothing is kept longer because the recording stopped.
    if (env.kiln_cloud) await cronJob('editor_days', () => pruneEditorDays(env));
    // An address a person typed and never confirmed (address.js) is cleared after 30 days, whatever
    // ADDRESS_CONFIRM says now.
    if (env.kiln_cloud) await cronJob('address_pending', () => prunePendingAddresses(env));
    // Usage pings from copies of Kiln that people run themselves (usage.js): rows older than 400 days go, wherever
    // there is a database, also after USAGE_RECEIVER was turned off.
    if (env.kiln_cloud) await cronJob('usage_prune', () => prunePings(env));
    // The marks and counts of gates.js go a day after their window ended.
    if (env.kiln_cloud) await cronJob('gates', () => pruneGates(env));
    // The addresses left in the box on kilncms.com (prospects.js) go after 90 days, whatever PROSPECTS says now.
    if (env.kiln_cloud) await cronJob('prospects', () => pruneProspects(env));
    // The emails of that box that waited for room under the service's limits. It is not called while PROSPECTS is off.
    if (env.kiln_cloud && prospectsOn(env)) await cronJob('prospects_waiting', () => sendWaitingProspects(env));
    // The email to a customer whose card was declined (card-failed.js). It is not called while CARD_FAILED_NOTE is off.
    if (cardFailedNoteOn(env)) await cronJob('card_failed', () => sendCardFailedNotes(env));
    // One email to a site's owner when suggestions or comments wait for them (waiting-notices.js, WAITING_NOTICES). The rows
    // it reads go with their site and after 180 days, whatever the setting says now.
    if (env.kiln_cloud) await cronJob('waiting', async () => { await pruneWaiting(env); return sendWaiting(env, { names: async (repo) => (await shelf(env, repo, { step: false })).names, hasAccess: siteHasAccess }); });
    // Form entries (forms.js) go after 90 days, and the forms and entries of a site no longer on Kiln, whatever FORMS says now.
    if (env.kiln_cloud) await cronJob('forms', () => pruneForms(env));
    // The automatic notes (auto-notes.js): the note each customer's stage calls for, by itself. Nothing while AUTO_NOTES is off;
    // only the operator's own accounts left off the list as "mine" while it is "mine".
    if (autoNotesMode(env) !== 'off') {
      const now = Date.now();
      await cronJob('auto_notes', () => runAutoNotes(env, { now, people: () => autoNotesPeople(env, { now }),
        invited: async (site) => (site?.repo ? (await getPeople(env, site.repo)).some(p => p && p.email) : null) }));
    }
    // The operator's morning list (owner-alerts.js): who to write to today, once a day, at the first run inside
    // the morning hours of the operator's time zone. It is not called while OWNER_ALERTS is off.
    if (ownerAlertsOn(env)) await cronJob('owner_summary', () => morningSummary(env));
    // Stripe's charges and fees for the Money page and Monday's mail (four-numbers.js): one read of the balance
    // transactions an Eastern day, totals only, kept in KV. Only on Kiln's own service, and only while billing is on.
    // Last but the heartbeat, so a slow answer from Stripe holds up none of the jobs above; each page has a
    // time limit, and so has the whole read.
    if (billingOn(env) && env.kiln_cloud) await cronJob('stripe_fees', () => keepStripeFeesFresh(env));
    // The schedule's heartbeat, last: when this run ended, for /healthz?deep=1 (`cron_age_s`) and the
    // outside watcher that reads it. It names no one, so it needs no setting. A copy someone runs
    // themselves writes it once an hour, not every run: KV's free plan allows 1,000 writes a day.
    if (!light || hourly) await noteHeartbeat(env);
  },
  // Mail an Email Routing rule hands to this worker (replies-in.js): forwarded to the
  // operator first, always; read for a reply only while REPLIES_IN is "on".
  async email(message, env, ctx) {
    await emailIn(message, env, ctx);
  },

  async fetch(request, env, ctx) {
    // Plain http is never answered: it is sent to the same address over https, a sign-in and a form
    // included (308 keeps a POST a POST), so no code, token or callback travels unencrypted. HSTS
    // (guarded) covers a browser only after its first https answer; this covers the first request.
    // A local development server (localhost, 127.0.0.1) has no certificate and is left alone.
    const asked = new URL(request.url);
    if (asked.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(asked.hostname)) {
      return new Response(null, { status: request.method === 'GET' || request.method === 'HEAD' ? 301 : 308, headers: { Location: `https://${asked.host}${asked.pathname}${asked.search}`, 'Cache-Control': 'no-store' } });
    }
    const response = await routeRequest(request, env, ctx);
    // An owner session that GitHub stopped accepting while this request was
    // being answered has been ended (endOwnerSession): whatever the route made
    // of that, the editor is told the sign-in has ended, so it can say so.
    if (endedSignIns.has(request)) return guarded(await cors(env, request, signinEnded()));
    return guarded(response);
  },
};

/**
 * The headers every answer of this service carries: browsers are told to come
 * here over HTTPS only, and not to guess a type the answer does not state. A
 * page (the sign-in pages, the setup page) may not be shown inside another
 * site's frame, where a press could be got from someone by a page laid over
 * it. Nothing of this service is meant to be framed: the editor opens sign-in
 * in a window of its own. An answer that already says one of these keeps its
 * own. Never throws: an answer it cannot copy goes out as it was.
 */
function guarded(res) {
  try {
    if (!res || res.status === 101 || res.webSocket) return res;
    const h = new Headers(res.headers);
    if (!h.has('Strict-Transport-Security')) h.set('Strict-Transport-Security', 'max-age=31536000');
    if (!h.has('X-Content-Type-Options')) h.set('X-Content-Type-Options', 'nosniff');
    if (/text\/html/i.test(h.get('Content-Type') || '')) {
      // The one page that names who may frame it (the forms check frame, forms.js) keeps that, with no X-Frame-Options to say otherwise.
      if (!h.has('X-Frame-Options') && !/frame-ancestors\s+(?!'none')/.test(h.get('Content-Security-Policy') || '')) h.set('X-Frame-Options', 'DENY');
      if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', "frame-ancestors 'none'");
      // Nothing between here and the browser may write into a page. Cloudflare otherwise adds its visitor count, a script from
      // an address of its own, to every page of a domain that has the count switched on: also to the one a sign-in link opens.
      if (!/no-transform/i.test(h.get('Cache-Control') || '')) h.append('Cache-Control', 'no-transform');
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  } catch { return res; }
}

async function routeRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    // The forms host (FORMS_ORIGIN, when it is a host of its own): forms and nothing else, so no other page of the service answers there.
    // The forms' link pages (/f/confirm/, /f/stop/, /f/off/) each read the database: counted for the address, as /notes/stop is.
    // So is the hidden check frame (/f/<id>/check), which reads it four times and whose address anyone can read in a page.
    const formLink = /^\/f\/(confirm|stop|off)\//.test(path) || /^\/f\/[a-z0-9]{20}\/check\/?$/.test(path);
    if (formsOnlyHost(env, url)) return path.startsWith('/f/') ? ((formLink && await rateLimited(request, env)) || await formsPublic(request, env)) : new Response('Not found', { status: 404 });
    // The box on kilncms.com (prospects.js): its own preflight and its own two origins, apart from the editors' CORS.
    if (path === '/prospects/ask') return await prospectsAsk(request, env);
    // A form on a customer's site (forms.js): public, its own preflight, open to every origin (it holds no session). 404 while FORMS is off.
    if (path.startsWith('/f/')) return (formLink && await rateLimited(request, env)) || await formsPublic(request, env);
    if (request.method === 'OPTIONS') return await cors(env, request, new Response(null, { status: 204 }));
    // GitHub tells the App when a repository changes: a hosted site is then
    // published again (hosted.js). Signed by GitHub, so it needs no session.
    if (path === '/gh/webhook' && request.method === 'POST') {
      return await handleGithubWebhook(request, env, ctx, { installationToken, hasAccess: siteHasAccess });
    }
    // Anonymous usage from copies of Kiln that people run themselves (usage.js): public, small, no session.
    // It answers 404 while USAGE_RECEIVER is off.
    if (path === '/usage/ping') return await usagePing(request, env);
    // A page opened on a site whose owner has visitor numbers on (visits.js): public, small, no session, and always the same empty answer.
    if (path === '/visit') return await takeVisit(request, env, { hasAccess: siteHasAccess, address: addressOf(request) });
    if (path.startsWith('/cloud/') || path.startsWith('/admin/cloud/')) {
      // What the dashboard does to a site's repository reads every page from
      // GitHub (and the checklist visits the site itself), so one address cannot
      // ask for it over and over: the same limit as the sign-in routes.
      // Adding a site is counted too: it asks GitHub, and an address typed with it is sent a link to confirm.
      // The routes the copying job answers on take no sign-in (the answer is signed instead, and how far it is comes
      // with the job's own word), so a stranger could hammer them: they are counted for the address like the others.
      // So is the look at which repositories Kiln's app can reach: each look asks GitHub.
      // And so are the two steps of connecting GitHub to an account that a dashboard asks for (/cloud/link/start
      // and /cloud/link/finish): the first makes a code, and the second is where a key could be guessed at.
      if (path.startsWith('/cloud/sites/') || (path === '/cloud/sites' && request.method === 'POST') || path.startsWith('/cloud/convert/') || path === '/cloud/github' || path.startsWith('/cloud/link/')) {
        const limited = await rateLimited(request, env);
        if (limited) return limited;
      }
      // What a person sends about their own account is counted the same way: an address, the first answers, where
      // they came from, an ask to be set up. Each writes to the database, and two of them have the operator or a
      // typed address written to.
      if (request.method === 'POST' && (path === '/cloud/account' || path.startsWith('/cloud/account/'))) {
        const limited = await rateLimited(request, env);
        if (limited) return limited;
        // While a typed address is sent a link to confirm it, giving one sends mail. That is also counted as the
        // sign-in links are (RL_MAIL, a minute at a time), so one machine cannot have Kiln write to address after address.
        if (path === '/cloud/account' && addressConfirmOn(env) && env.RL_MAIL) {
          const { success } = await env.RL_MAIL.limit({ key: connectionGroup(addressOf(request)) });
          if (!success) return tooOften(env, request, { limit: 'address' });
        }
      }
      // The dashboard's routes get the App's token for a repository from here (cloud.js cannot import this file).
      // `pkcs1`: a GitHub App's private key as GitHub hands it out, rewrapped for the signer (keeps.js, for the app that makes repositories).
      // `later`: work that goes on after the answer is sent (a copied site put on Kiln's hosting, bring.js). Absent where nothing can wait.
      const later = ctx && typeof ctx.waitUntil === 'function' ? (work) => ctx.waitUntil(work) : null;
      const r = await handleCloud(request, env, url, path, { installationToken, lookToken, readBody: readBodyCapped, readBytes: readBytesCapped, editorSession: keptEditorSession, people: { list: getPeople, save: savePerson, drop: takePersonOff, pushAnswer, name: peopleName, admit: admitRepo }, tokens: { list: listTokens, make: makeToken, end: endToken }, carryOver, page: html, pkcs1: (pem) => bufToB64(pkcs1PemToPkcs8Der(pem)), later });
      if (r) return await cors(env, request, r);
    }

    // Capability handshake (SOURCE-MODE-SPEC §13): the editor reads `modes`
    // to decide whether this worker can edit generator sources — a healthz
    // without it means an old worker and source fields render read-only.
    // Still a 200 that says ok, so status-probing monitors keep working.
    if (path === '/healthz') {
      // `renameMovesAll` tells `kiln doctor` that this worker brings everything a
      // site stores along when its repository is renamed, not the people list alone.
      // `sourceWas`: an edit to a content file that says what its field held is
      // left out when the file no longer says that (worker/source.js changedSinceRead).
      // `sourceMarkdown`: a formatted Markdown body (and MDX prose) may be written,
      // keeping the markup and the code it holds (markdownProblems, astro sameCode).
      // `sourceMedia`: a picture field is written only with a picture that is in
      // the repository, and Markdown may not name a new one that is not (picturesToCheck).
      // `sourceEntries`: entries are added, copied and removed (/source/create,
      // /source/remove), read whole (/source/fields), listed by version
      // (/source/history), and content-file edits can be scheduled.
      // `sourceSets`: /source/commit and /source/revert also take { files: [...] }
      // and write every file of the set as one commit (commitSourceSet).
      // `sourceAddresses`: pictures and links of a React app can be changed. What may stand at such a place is
      // decided from the words file (worker/source.js appPlaces), and a picture must be in the repository.
      // `ownerSessions`: an owner's GitHub sign-in can stay on this worker
      // (/auth/login keep=server, /auth/session, /auth/adopt), and the owner's
      // calls then go through /gh/* with a session, as an invited editor's do.
      // `emailSignIn`: this worker can send sign-in links (/email/*), so the
      // dashboard may offer them beside Continue with Google.
      const basic = { ok: true, modes: ['html', 'source'], adapters: adapterIds(), version: WORKER_VERSION, aiConfigured: !!env.AI_API_KEY, memberSessions: true, renameMovesAll: true, sourceWas: true, sourceMarkdown: true, sourceMedia: true, sourceEntries: true, sourceSets: true, sourceAddresses: true, ownerSessions: true, emailSignIn: customerMailOn(env), keeps: keepsReady(env), brings: bringOn(env), ...deployedBuild(env) };
      // ?repo=: how people sign in at the site with that repository, for the sign-in card at its /kiln (src/kiln.js).
      // `ownerSignIn` holds the owner's ways: GitHub, or, where we keep the site's files, the ways an owner with no
      // GitHub account has (cloud.js, keptOwnerAtSite). The repository's name alone says which.
      const at = url.searchParams.get('repo');
      if (at) Object.assign(basic, { googleSignIn: googleReady(env), ownerSignIn: inKeepOrg(env, at) ? [...(googleReady(env) ? ['google'] : []), ...(customerMailOn(env) ? ['email'] : [])] : ['github'] });
      // ?deep=1 asks the things publishing depends on. A plain GET stays a
      // constant 200 that touches nothing, as every editor and monitor expects.
      if (url.searchParams.get('deep') === '1') {
        const limited = await rateLimited(request, env);
        if (limited) return limited;
        const deep = await deepHealth(env);
        // `cron_age_s`: seconds since the five-minute schedule last ran (noteHeartbeat), or null; on a copy
        // someone runs themselves, since its hourly run (up to about 3,900). Information
        // for the outside watcher only: it is never one of the checks that can fail, which the release script reads.
        return await cors(env, request, json({ ...basic, ok: deep.failed.length === 0, checks: deep.checks, failed: deep.failed, cron_age_s: await cronAgeSeconds(env) }, deep.failed.length ? 503 : 200));
      }
      return await cors(env, request, json(basic));
    }
    // Where a site address stands, for the editor to say so on the page: a
    // refusal for an address that may not be edited is one the browser will
    // not let the editor read, so without this an ended trial looked like
    // "the site could not be reached". It tells no more than a preflight
    // does, apart from "this address was on Kiln Cloud and its trial or plan
    // has ended", and anyone may ask it (no sign-in, readable from any page).
    if (path === '/standing' && request.method === 'GET') {
      const limited = await standingLimited(request, env);
      if (limited) return limited;
      const answer = await siteStanding(env, url.searchParams.get('origin') || request.headers.get('Origin') || '');
      return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    }
    if (path === '/setup') return setupPage(url, env);
    if (path === '/setup/callback') return setupCallback(url, env);
    if (path === '/setup/status') return setupStatus(env);
    if (path === '/setup/install-check') {
      const limited = await rateLimited(request, env);
      if (limited) return limited;
      const repo = url.searchParams.get('repo') || '';
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ error: 'bad repo' }, 400);
      const tok = await installationToken(env, repo);
      // For `kiln doctor`: does GitHub still know this repository by this
      // name, and is it the repository the worker has on record for it?
      // Booleans only: the current name of a private repository is not
      // handed to whoever asks about an old one.
      return json({ repo, installed: !!tok, ...(tok ? await repoStanding(env, repo) : {}) });
    }
    if (path === '/auth/login') return authLogin(url, env);
    if (path === '/auth/callback') return authCallback(url, env);
    if (path === '/auth/refresh' && request.method === 'POST') return await cors(env, request, await authRefresh(request, env));
    if (path === '/auth/logout' && request.method === 'POST') return await cors(env, request, await authLogout(request, env));
    if (path === '/auth/session' && request.method === 'GET') return (await workLimited(request, env)) || await cors(env, request, await authSession(request, env));
    if (path === '/auth/adopt' && request.method === 'POST') return (await rateLimited(request, env)) || await cors(env, request, await authAdopt(request, env));
    // An owner session (X-Kiln-Session naming an osess: record) is looked up
    // once here, for every route below: its address is checked and its GitHub
    // token renewed when it is about to run out. A session that has ended is
    // answered here; an id that names no owner session goes on as before (it
    // may be an invited editor's).
    {
      const owner = await ownerSessionFor(request, env);
      if (owner && owner.refuse) return await cors(env, request, owner.refuse);
      if (owner) owners.set(request, owner);
    }
    // Forms from the owner's editor (forms.js): an owner session only, never an invited editor's; 404 while FORMS is off.
    // The session is not enough by itself: as on every other owner route, the person must still be allowed to change
    // the repository (requirePush), for a read as for a write. A person taken off it gets the answer those routes give.
    if (path === '/editor/forms' && (request.method === 'GET' || request.method === 'POST')) {
      const owner = owners.get(request) || null;
      return (await workLimited(request, env)) || await cors(env, request, await formsEditor(request, env, url, owner, { kept: isKeptSession(owner?.sess),
        mayChange: () => requirePush(request, owner.sess.repo, env), refused: () => forbidden(request, env, owner.sess.repo) }));
    }
    if (path === '/members/check' && request.method === 'POST') return await memberCheck(request, env);
    if (path === '/members/pass' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await memberPass(request, env));
    if (path === '/admin/people' && request.method === 'GET') return await cors(env, request, await peopleList(request, env, url));
    if (path === '/admin/people' && request.method === 'POST') return await cors(env, request, await used(request, env, (b) => (b?.role === 'editor' ? 'invite_editor' : b?.role === 'member' ? 'invite_member' : null), () => peopleUpsert(request, env)));
    if (path === '/admin/people/remove' && request.method === 'POST') return await cors(env, request, await peopleRemove(request, env));
    if (path === '/page/moved' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await pageMoved(request, env));
    if (path === '/admin/api-tokens' && request.method === 'GET') return (await workLimited(request, env)) || await cors(env, request, await apiTokenList(request, env, url));
    if (path === '/admin/api-tokens' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'api_token', () => apiTokenCreate(request, env)));
    if (path === '/admin/api-tokens/revoke' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await apiTokenRevoke(request, env));
    if (path === '/api/v1/pages' && request.method === 'GET') return (await rateLimited(request, env)) || await cors(env, request, await apiPages(request, env, url));
    if (path === '/api/v1/fields' && request.method === 'GET') return (await rateLimited(request, env)) || await cors(env, request, await apiFields(request, env, url));
    if (path === '/api/v1/edits' && request.method === 'PATCH') return (await rateLimited(request, env)) || await cors(env, request, await apiEdits(request, env));
    if (path === '/schedule' && request.method === 'POST') return await cors(env, request, await used(request, env, 'schedule', () => scheduleCreate(request, env)));
    if (path === '/schedules' && request.method === 'GET') return await cors(env, request, await scheduleList(request, env, url));
    if (path === '/schedule/cancel' && request.method === 'POST') return await cors(env, request, await scheduleCancel(request, env));
    if (path === '/presence' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await presencePing(request, env));
    if (path === '/comments' && request.method === 'GET') return await cors(env, request, await commentList(request, env, url));
    if (path === '/comments' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'comment', () => commentPost(request, env)));
    if (path === '/comments/counts' && request.method === 'GET') return await cors(env, request, await commentCounts(request, env, url));
    if (path === '/comments/resolve' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await commentResolve(request, env));
    if (path === '/comments/delete' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await commentDelete(request, env));
    if (path === '/suggestions' && request.method === 'GET') return await cors(env, request, await suggestionList(request, env, url));
    if (path === '/suggestions' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'suggestion', () => suggestionCreate(request, env)));
    if (path === '/suggestions/decide' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await suggestionDecide(request, env));
    if (path === '/ai/assist' && request.method === 'POST') return (await rateLimited(request, env)) || await cors(env, request, await used(request, env, 'writing_helper', () => aiAssist(request, env)));
    if (path === '/source/commit' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, (b) => (Array.isArray(b?.files) && b.files.length > 1 ? 'publish_many' : null), () => sourceCommit(request, env)));
    if (path === '/source/read' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await sourceReadField(request, env));
    if (path === '/source/revert' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'revert', () => sourceRevert(request, env)));
    if (path === '/source/duplicate' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'page_added', () => sourceDuplicate(request, env)));
    if (path === '/source/create' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'page_added', () => sourceCreate(request, env)));
    if (path === '/source/remove' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'page_removed', () => sourceRemove(request, env)));
    if (path === '/source/fields' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await sourceFields(request, env));
    if (path === '/source/history' && request.method === 'POST') return (await workLimited(request, env)) || await cors(env, request, await used(request, env, 'history', () => sourceHistory(request, env)));
    if (path === '/google/login') return (await rateLimited(request, env)) || googleLogin(url, env);
    if (path === '/google/callback') return googleCallback(url, env, request);
    if (path === '/google/claim' && request.method === 'POST') return (await rateLimited(request, env)) || googleClaim(request, env);
    // Sign-in by a link and a code sent to an address on a site's list (see "Email sign-in").
    if (path === '/email/login' && request.method === 'GET') return (await rateLimited(request, env)) || emailLoginPage(url, env);
    if (path === '/email/login' && request.method === 'POST') return (await rateLimited(request, env)) || emailLoginSend(request, url, env, ctx);
    if (path === '/email/open' && request.method === 'GET') return (await rateLimited(request, env)) || emailOpenPage(url, env);
    if (path === '/email/open' && request.method === 'POST') return (await rateLimited(request, env)) || emailOpenFinish(request, env);
    // The link at the foot of every automatic note (auto-notes.js): the page reads and changes nothing, the press stops them.
    if (path === '/notes/stop' && request.method === 'GET') return (await rateLimited(request, env)) || stopNotesPage(url);
    if (path === '/notes/stop' && request.method === 'POST') return (await rateLimited(request, env)) || stopNotes(request, env, { now: Date.now() });
    if (path === '/email/code' && request.method === 'POST') return (await rateLimited(request, env)) || emailCodeFinish(request, env);
    // The commit proxy runs on the shared App installation token: it is counted
    // for each session (workLimited), so one editor can't exhaust the owner's
    // GitHub quota and stop everyone else's editing, and a request with no
    // session this worker holds is counted for its address. No-op unless a
    // limiter is bound.
    if (path.startsWith('/gh/')) return (await workLimited(request, env)) || await cors(env, request, await ghProxy(request, env, path.slice(3) + url.search));

    return new Response('kiln-auth: not found', { status: 404 });
  } catch (err) {
    console.error('[kiln-auth]', err.stack || err);
    // The detail stays in the log: an error's text can name internals.
    return await cors(env, request, json({ error: 'internal', message: 'Something went wrong on the Kiln service. Try again; if it keeps happening, write to hello@kilncms.com.' }, 500));
  }
}

const CRON_HEARTBEAT = 'hb:cron';

/** The five-minute run's heartbeat in KV: the time it ended. Never throws; one not written is said in a log line. */
async function noteHeartbeat(env, now = Date.now()) {
  try { await env.KILN.put(CRON_HEARTBEAT, String(now)); }
  catch (e) { console.warn(JSON.stringify({ evt: 'cron_heartbeat_not_written', detail: String(e?.message || e).slice(0, 160) })); }
}

// ─── The five-minute run, kept light ─────────────────────────────────────────
// A copy of Kiln someone runs themselves (no Kiln Cloud database bound) is often
// on Cloudflare's free plan, whose KV allows 1,000 listings and 1,000 writes a
// day for the whole account, shared with every other worker in it. Listing the
// scheduled publishes and the repository moves on every run (three listings,
// 288 runs a day: 864 listings) and writing the heartbeat (288 writes) used most
// of that with nothing scheduled, and the account's own workers ran out.
//
// There, the run reads a few small keys (reads are plentiful: 100,000 a day)
// and lists only when one says something is due:
//  - cron:next { at, listed }: written by the run alone, after it listed (at
//    `listed`): when it next has something to look at (null: nothing).
//  - cron:note:0 to 3 { at, wrote }: written by a request alone, when a publish
//    is scheduled for `at` or a move begins (at: now), in one of four keys picked
//    at random. A note is waiting until a run lists that began more than
//    MOVE_LIST_LAG_MS after it was written (KV listings and reads in another
//    place can be a minute behind a write); until then the run looks at its time.
// The run never writes a note and a request never writes cron:next, so neither
// can undo the other. Two requests in different places that write the same note
// within about a minute can lose the earlier time; once an hour the run lists
// anyway, so such a schedule waits an hour at most. A copy that has never
// written cron:next (just updated) lists on its first run. Kiln Cloud lists
// every run, as before. (A copy rolled back to 0.19.23 or older and updated
// again keeps its cron:next: what was scheduled meanwhile waits for the hourly run.)

const CRON_NEXT = 'cron:next';
const CRON_NOTES = ['cron:note:0', 'cron:note:1', 'cron:note:2', 'cron:note:3'];
// A schedule that was due and is still there after a run (GitHub could not be
// reached, the page has gone): looked at every run for this long after it was
// due, as before, then at the hourly run only, until it goes out or expires.
const CRON_HELD_RETRY_MS = 60 * 60 * 1000;

/**
 * Is KV kept light here? Everywhere but Kiln Cloud, whose service has the
 * database: a copy someone runs themselves, often on Cloudflare's free plan.
 * The five-minute run and who-is-online's listings go by it.
 */
function kvKeptLight(env) {
  return !env.kiln_cloud;
}

/** A small JSON key as { known, at, listed, wrote }: known false when it was never written, cannot be read, or is not that shape. */
async function readCronKey(env, key) {
  try {
    const v = await env.KILN.get(key, 'json');
    if (!v || typeof v !== 'object' || !('at' in v)) return { known: false, at: null, listed: 0, wrote: 0 };
    const at = v.at === null ? null : Number(v.at);
    if (at !== null && !Number.isFinite(at)) return { known: false, at: null, listed: 0, wrote: 0 };
    return { known: true, at, listed: Number(v.listed) || 0, wrote: Number(v.wrote) || 0 };
  } catch { return { known: false, at: null, listed: 0, wrote: 0 }; }
}

/** cron:next and the four notes, read once at the start of a run. */
async function readCronWaits(env) {
  const [next, ...notes] = await Promise.all([CRON_NEXT, ...CRON_NOTES].map(k => readCronKey(env, k)));
  return { next, notes };
}

/** Is this note still waiting: written too late for the last listing to have shown what it notes? */
function noteWaiting(note, next) {
  return note.known && note.at !== null && (!next.known || note.wrote > next.listed - MOVE_LIST_LAG_MS);
}

/** Does the run have scheduled publishes or moves to look at? Unknown: yes. */
function cronHasWork({ next, notes }, now = Date.now()) {
  if (!next.known || (next.at !== null && next.at <= now)) return true;
  return notes.some(n => noteWaiting(n, next) && n.at <= now);
}

/**
 * A publish scheduled for `at`, or a move begun (at: now): the five-minute run
 * looks at the time. Only where KV is kept light; never throws (the hourly run
 * finds a schedule whose note was not written).
 */
async function noteCronWork(env, at) {
  if (!kvKeptLight(env)) return;
  const key = CRON_NOTES[Math.floor(Math.random() * CRON_NOTES.length)];
  try {
    const [next, was] = await Promise.all([readCronKey(env, CRON_NEXT), readCronKey(env, key)]);
    // A note in this key that is still waiting keeps its time, if it is the earlier.
    const when = noteWaiting(was, next) && was.at < at ? was.at : at;
    await env.KILN.put(key, JSON.stringify({ at: when, wrote: Date.now() }));
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'cron_next_not_written', detail: String(e?.message || e).slice(0, 160) }));
  }
}

/**
 * After a run that listed (it began at `began`): write in cron:next when it next
 * has something to look at. `sched` is what runDueSchedules answered (the
 * earliest time a stored schedule wants, or null), `moves` how many moves
 * continueMoves found; undefined for a job that failed, which is looked at again
 * next run. `waits` is what the run read at its start. Written only when the
 * time changed or a note was waiting (this listing is what settles it), not
 * when the stored time is already due and stays due, and not over a later
 * run's word. Never throws.
 */
async function settleCronNext(env, { sched, moves, began, waits }) {
  try {
    const wants = [];
    if (sched === undefined || moves === undefined || moves > 0) wants.push(began);
    if (typeof sched === 'number') wants.push(sched);
    const at = wants.length ? Math.min(...wants) : null;
    const { next, notes } = waits;
    const waiting = notes.some(n => noteWaiting(n, next));
    if (next.known && next.at === at && !waiting) return;
    // Looked at again next run either way (a job failed, a move is under way, a post could not go out):
    // the time already stored is due, so nothing is written. A job failing all day writes nothing.
    if (next.known && next.at !== null && next.at <= began && at !== null && at <= began && !waiting) return;
    // A later run has listed and written since this one began (this one ran long): its word stands.
    const now = await readCronKey(env, CRON_NEXT);
    if (now.known && now.listed > began) return;
    await env.KILN.put(CRON_NEXT, JSON.stringify({ at, listed: began }));
  } catch (e) {
    console.warn(JSON.stringify({ evt: 'cron_next_not_written', detail: String(e?.message || e).slice(0, 160) }));
  }
}

/** Seconds since the five-minute run last wrote its heartbeat; null when it never has, or KV could not be asked. */
async function cronAgeSeconds(env, now = Date.now()) {
  try {
    const at = Number(await env.KILN.get(CRON_HEARTBEAT));
    return at > 0 ? Math.max(0, Math.round((now - at) / 1000)) : null;
  } catch { return null; }
}

/**
 * A change GitHub did not take (problems.js), for the site of `repo`, by the
 * door it came through. Nothing is noted while PROBLEM_TALLY is off; once it is
 * written, three within an hour are an alert to the operator (alerts.js).
 */
async function publishNotTaken(env, repo, via) {
  if (await notePublishFailed(env, repo, via)) await alertPublishes(env);   // three within an hour (alerts.js)
}

/**
 * Feature use (feature-use.js): a request the service answered with success
 * is one use of its feature, for the site its body names. `feature` is the
 * feature, or a function of the body that answers it (null: not counted).
 * While FEATURE_USE is off the request is answered as it always was, and its
 * body is read once.
 */
async function used(request, env, feature, answer) {
  if (!featuresOn(env)) return answer();
  const peek = request.clone();
  const res = await answer();
  if (res && res.status >= 200 && res.status < 300) {
    const body = await peek.json().catch(() => null);
    const name = typeof feature === 'function' ? feature(body) : feature;
    if (name && body && typeof body.repo === 'string') await noteFeature(env, { feature: name, repo: body.repo });
  }
  return res;
}

/** Run one scheduled job, and say in one structured line how it went. Never throws: answers what the job answered, or undefined when it failed. */
async function cronJob(job, fn) {
  const t0 = Date.now();
  try {
    const out = await fn();
    console.log(JSON.stringify({ evt: 'cron', job, ok: true, ms: Date.now() - t0 }));
    return out;
  } catch (err) {
    console.error(JSON.stringify({ evt: 'cron', job, ok: false, ms: Date.now() - t0, error: String((err && err.message) || err).slice(0, 300) }));
    return undefined;   // the job failed: what it would have said is not known
  }
}

/**
 * The deep health check: can this worker do what publishing needs right now?
 *   kv    the KV namespace answers
 *   d1    the Kiln Cloud database answers (only where one is bound)
 *   app   the GitHub App's credentials are there, its key can sign, and GitHub
 *         accepts what it signs
 * Each is 'ok', 'failed' or 'not configured'. Only those words leave here:
 * never an error message, a key or an id.
 */
async function deepHealth(env) {
  const checks = {};
  let creds = null;
  try { creds = await env.KILN.get('app:creds', 'json'); checks.kv = 'ok'; }
  catch { checks.kv = 'failed'; }
  if (env.kiln_cloud) {
    try { await env.kiln_cloud.prepare('SELECT 1 AS up').first(); checks.d1 = 'ok'; }
    catch { checks.d1 = 'failed'; }
  } else checks.d1 = 'not configured';
  if (checks.kv === 'failed') checks.app = 'failed';
  else if (!creds) checks.app = 'not configured';   // a worker nobody has run /setup on cannot publish
  else {
    try {
      const jwt = await appJwt(creds);
      const res = await fetch(`${GH}/app`, { headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
      checks.app = res.ok ? 'ok' : 'failed';
    } catch { checks.app = 'failed'; }
  }
  const failed = Object.keys(checks).filter(k => checks[k] === 'failed' || (k === 'app' && checks[k] === 'not configured'));
  return { checks, failed };
}

/**
 * Which build is this? `build` is the commit the worker was deployed from,
 * passed at deploy time (scripts/release.mjs: --var KILN_BUILD:<sha>), and
 * `deploy` is Cloudflare's own record of the upload when that binding exists.
 * Both are absent on a worker deployed by hand; neither is a secret.
 */
function deployedBuild(env) {
  const out = {};
  if (typeof env.KILN_BUILD === 'string' && /^[\w.-]{1,40}$/.test(env.KILN_BUILD)) out.build = env.KILN_BUILD;
  const meta = env.CF_VERSION_METADATA;
  if (meta && typeof meta === 'object' && meta.id) out.deploy = { id: String(meta.id), tag: String(meta.tag || ''), at: String(meta.timestamp || '') };
  return out;
}

// ─── CORS ────────────────────────────────────────────────────────────────────

async function originAllowed(env, origin) {
  if (!origin) return false;
  const envList = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (envList.includes(origin)) return true;          // static: demo, self-host, localhost
  if (env.kiln_cloud) {
    // Kiln Cloud: a site that is paying or trialing, or still inside what it
    // paid for after cancelling, or inside the grace after a failed charge.
    try {
      if (await cloudSiteForOrigin(env, origin)) return true;
    } catch (e) { /* fail-safe: if D1 is unreachable, fall back to the static list */ }
  }
  return false;
}

/** May this address be edited through this worker, and if not, why (when the worker can tell). */
async function siteStanding(env, origin) {
  let o = '';
  try { o = new URL(origin).origin; } catch { return { editable: false, reason: 'unknown' }; }
  if (await originAllowed(env, o)) return { editable: true };
  const standing = env.CLOUD_DASHBOARD ? await cloudOriginStanding(env, o) : null;
  if (standing && standing.known) return { editable: false, reason: standing.trialEnded ? 'trial_ended' : 'plan_ended', dashboard: env.CLOUD_DASHBOARD };
  return { editable: false, reason: 'unknown' };
}

/**
 * The page a person gets when they try to sign in on an address this worker
 * does not serve. On Kiln Cloud that is nearly always one of two things, and
 * each has its own next step: the site's free trial or plan has ended (the
 * owner subscribes in the dashboard), or the site was never added there (it
 * is added, with exactly this address). Only someone who runs the worker
 * themselves is told about ALLOWED_ORIGINS.
 */
async function originRefused(env, origin) {
  const dash = env.CLOUD_DASHBOARD || '';
  const standing = dash ? await cloudOriginStanding(env, origin) : null;
  const where = origin ? `<strong>${esc(origin)}</strong>` : 'this address';
  const toDash = `<p><a class="btn" href="${esc(dash)}">Open the Kiln dashboard</a></p>`;
  if (standing && standing.known) {
    return html(`<h1>${standing.trialEnded ? 'This site’s free trial has ended' : 'This site’s Kiln plan has ended'}</h1>
      <p>Editing is switched off for ${where} until its owner subscribes${standing.trialEnded ? '' : ' again'}.
         The site itself, and everything already published, are untouched.</p>
      <p>If the site is yours, open the Kiln dashboard and press <em>Subscribe</em> on its row.
         Editing comes back as soon as the payment is confirmed.</p>${toDash}`, 403);
  }
  if (standing) {
    return html(`<h1>This site is not on Kiln Cloud yet</h1>
      <p>Nobody has added ${where} in the Kiln dashboard, so there is nothing to sign in to here.</p>
      <p>If you are setting the site up, add it in the dashboard with exactly this address.
         An address with <code>www.</code> and the same one without it are two different addresses.</p>${toDash}`, 403);
  }
  return html(`<h1>This address is not on the list</h1>
    <p>${where} is not one of the sites this sign-in service works for.</p>
    <p>If you run the service yourself, add the address to <code>ALLOWED_ORIGINS</code> in its
       wrangler configuration and deploy it again.</p>`, 403);
}

async function cors(env, request, response) {
  const origin = request.headers.get('Origin');
  const ok = await originAllowed(env, origin);
  const h = new Headers(response.headers);
  if (ok) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Vary', 'Origin');
    h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    h.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Kiln-Session');
    h.set('Access-Control-Max-Age', '86400');
  }
  return new Response(response.body, { status: response.status, headers: h });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}

// ─── Rate limiting (graceful) ────────────────────────────────────────────────
// Two optional [[unsafe.bindings]] ratelimit bindings (see wrangler.toml). With
// neither bound, nothing is limited.
//
//   RL        a small count for one network address (100 a minute as shipped):
//             the sign-in routes, the dashboard's reading of a repository, and
//             every request that names no session this worker holds.
//   RL_ROOMY  a roomier count (120 a minute as shipped) for people at work:
//             a signed-in person's requests are counted for their own session,
//             so several editors behind one address do not use up each other's
//             share, and the public /standing read is counted for the address.
//             Without it those two are counted on RL, each still on its own.
//
// A session id that names no session is not a way round the address count: it
// is looked up (two KV reads at most, nothing at GitHub), found to be nobody's,
// and counted for the address like a request with no session at all. (One of
// the two reads is the one routeRequest makes anyway, see ownerRecord.)
const TOO_OFTEN = 'Too much was asked of the Kiln service from here in the last minute. Please wait a minute, then try again.';
const RETRY_AFTER_S = 60;   // both limiters count by the minute
const addressOf = (request) => request.headers.get('CF-Connecting-IP') || 'unknown';

/** What every limiter answers with: a 429 that says when to ask again, in its body and in Retry-After. */
async function tooOften(env, request, { open = false, limit = null } = {}) {
  // The security log (security-log.js): which limit refused, never the address or session it counted.
  await noteSecurity(env, { kind: 'rate_limited', detail: limit });
  const res = await cors(env, request, new Response(JSON.stringify({ error: TOO_OFTEN, code: 'too_often', retry_after: RETRY_AFTER_S }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': String(RETRY_AFTER_S), 'Access-Control-Expose-Headers': 'Retry-After', 'Cache-Control': 'no-store' },
  }));
  if (open) res.headers.set('Access-Control-Allow-Origin', '*');   // /standing is readable from any page
  return res;
}

/** The address count: sign-in routes, the dashboard, and whatever comes without a session. Null to carry on. */
async function rateLimited(request, env) {
  if (!env.RL) return null;
  const { success } = await env.RL.limit({ key: connectionGroup(addressOf(request)) });
  return success ? null : tooOften(env, request, { limit: 'address' });
}

/** The public /standing read, which every editor's page asks once: counted for the address, apart from the sign-in routes. */
async function standingLimited(request, env) {
  const limiter = env.RL_ROOMY || env.RL;
  if (!limiter) return null;
  const { success } = await limiter.limit({ key: `standing:${connectionGroup(addressOf(request))}` });
  return success ? null : tooOften(env, request, { open: true, limit: 'standing' });
}

const KNOWN_SESSION_MS = 5 * 60 * 1000;
const KNOWN_SESSIONS_MAX = 2000;
const knownSessions = new WeakMap();   // the KV store → Map(session id → the time it is known until)

/**
 * The session id a request names, when this worker holds that session (an
 * owner's or an invited editor's, not yet over); '' when it names none, or
 * one nobody has. Asked of KV once, then remembered here for five minutes, so
 * a person at work costs no extra read. This decides only whose count a
 * request goes on: what the session may do is still judged by each route.
 */
async function realSession(request, env) {
  const id = request.headers.get('X-Kiln-Session') || '';
  if (!OWNER_SESSION_RE.test(id) || !env.KILN) return '';
  let known = knownSessions.get(env.KILN);
  if (!known) { known = new Map(); knownSessions.set(env.KILN, known); }
  const now = Date.now();
  if ((known.get(id) || 0) > now) return id;
  let real = false;
  try {
    const o = await ownerRecord(request, env, id);
    if (isOwnerRecord(o)) real = ownerSessionEnds(o) >= now;
    else {
      const e = await env.KILN.get(`esess:${id}`, 'json');
      real = !!e && typeof e === 'object' && (!e.exp || e.exp >= now);
    }
  } catch { real = false; }   // the store could not be asked: counted for the address
  if (!real) { known.delete(id); return ''; }
  if (known.size >= KNOWN_SESSIONS_MAX) known.clear();
  known.set(id, now + KNOWN_SESSION_MS);
  return id;
}

/**
 * The count for the routes a signed-in person's editor asks as they work
 * (reading and saving pages through /gh/*, presence, comments, suggestions,
 * content files). A request with a session this worker holds is counted for
 * that session; any other is counted for its address, as rateLimited does.
 */
async function workLimited(request, env) {
  if (!env.RL && !env.RL_ROOMY) return null;
  const id = await realSession(request, env);
  if (!id) return rateLimited(request, env);
  const limiter = env.RL_ROOMY || env.RL;
  const { success } = await limiter.limit({ key: `session:${id.slice(0, 32)}` });
  return success ? null : tooOften(env, request, { limit: 'session' });
}

// ─── One-time GitHub App setup (manifest flow) ──────────────────────────────

async function setupPage(url, env) {
  const existing = await env.KILN.get('app:creds', 'json');
  if (existing) {
    return html(`
      <h1>Kiln is already configured ✓</h1>
      <p>GitHub App: <strong>${esc(existing.slug)}</strong> (id ${existing.app_id})</p>
      <p><a class="btn" href="https://github.com/apps/${esc(existing.slug)}/installations/new">Install / manage on your repos →</a></p>`);
  }
  const manifest = {
    name: 'Kiln CMS',
    url: 'https://kilncms.com',
    redirect_url: `${selfOrigin(url, env)}/setup/callback`,
    callback_urls: [`${selfOrigin(url, env)}/auth/callback`],
    public: false,
    request_oauth_on_install: false,
    default_permissions: { contents: 'write', metadata: 'read', deployments: 'read', statuses: 'read' },
    default_events: [],
  };
  return html(`
    <h1>Set up Kiln's GitHub App</h1>
    <p>This registers <strong>Kiln CMS</strong> as a GitHub App under your account.
       Everything is filled in already: GitHub shows you one page with a green button to confirm.</p>
    <p>If the name "Kiln CMS" is taken, just edit the name on GitHub's page before confirming.</p>
    <form action="https://github.com/settings/apps/new" method="post">
      <input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
      <button class="btn" type="submit">Create the Kiln GitHub App →</button>
    </form>
    <p class="dim">After you confirm, GitHub sends you straight back here and the credentials
       are captured automatically. You never copy a secret.</p>`);
}

async function setupCallback(url, env) {
  const code = url.searchParams.get('code');
  if (!code) return html('<h1>Missing code</h1><p>Start again at <a href="/setup">/setup</a>.</p>', 400);
  const existing = await env.KILN.get('app:creds', 'json');
  if (existing) return Response.redirect(`${selfOrigin(url, env)}/setup`, 302);

  const res = await fetch(`${GH}/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA },
  });
  if (!res.ok) {
    const body = await res.text();
    return html(`<h1>GitHub rejected the conversion (${res.status})</h1><pre>${esc(body)}</pre>
      <p>The code may have expired (1 hour limit). <a href="/setup">Try again</a>.</p>`, 502);
  }
  const app = await res.json();
  const pk8 = bufToB64(pkcs1PemToPkcs8Der(app.pem));
  await env.KILN.put('app:creds', JSON.stringify({
    app_id: app.id,
    slug: app.slug,
    client_id: app.client_id,
    client_secret: app.client_secret,
    pk8,
  }));
  return html(`
    <h1>Kiln GitHub App created ✓</h1>
    <p>App <strong>${esc(app.slug)}</strong> (id ${app.id}) is registered and its credentials are stored.</p>
    <h2>Last step: install it on your site's repo</h2>
    <p><a class="btn" href="https://github.com/apps/${esc(app.slug)}/installations/new">Install on a repository →</a></p>
    <p class="dim">Pick "Only select repositories" and choose your site repo. That's the whole point:
       Kiln only ever touches the repos you explicitly select.</p>`);
}

async function setupStatus(env) {
  const creds = await env.KILN.get('app:creds', 'json');
  return json(creds
    ? { configured: true, slug: creds.slug, app_id: creds.app_id, client_id: creds.client_id }
    : { configured: false });
}

// ─── Admin OAuth (GitHub App user flow) ──────────────────────────────────────

/**
 * The page of the site to go back to after a sign-in, without what stands behind a `#`: the sign-in itself travels there,
 * and anybody can write a link that already holds one of their own.
 */
const wayBack = (to) => String(to || '/').split('#')[0] || '/';

async function authLogin(url, env) {
  const creds = await env.KILN.get('app:creds', 'json');
  if (!creds) return html('<h1>Kiln is not set up yet</h1><p>Visit <a href="/setup">/setup</a> first.</p>', 503);

  const origin = url.searchParams.get('origin') || '';
  const returnTo = wayBack(url.searchParams.get('return_to'));
  if (!(await originAllowed(env, origin))) return originRefused(env, origin);
  if (!returnTo.startsWith('/')) return html('<h1>Bad return_to</h1>', 400);

  // keep=server: the GitHub sign-in stays on this worker and the site is
  // handed an owner session for one repository (see "Owner sessions"). Without
  // it, the old way: the site is handed the GitHub token itself.
  const keep = url.searchParams.get('keep') === 'server' ? 'server' : null;
  const repo = url.searchParams.get('repo') || '';
  if (keep && !REPO_RE.test(repo)) return badRepoPage();

  const nonce = crypto.randomUUID();
  await env.KILN.put(`state:${nonce}`, JSON.stringify(keep ? { origin, returnTo, keep, repo } : { origin, returnTo }), { expirationTtl: 600 });

  const params = new URLSearchParams({
    client_id: creds.client_id,
    redirect_uri: `${selfOrigin(url, env)}/auth/callback`,
    state: nonce,
  });
  return Response.redirect(`https://github.com/login/oauth/authorize?${params}`, 302);
}

async function authCallback(url, env) {
  const code = url.searchParams.get('code');
  const nonce = url.searchParams.get('state');
  if (!code || !nonce) return html(troubleBody(HALF_A_SIGN_IN), HALF_A_SIGN_IN.status);

  const stateKey = `state:${nonce}`;
  const state = await env.KILN.get(stateKey, 'json');
  if (!state) return html(troubleBody(STALE_SIGN_IN), STALE_SIGN_IN.status);
  await env.KILN.delete(stateKey); // single use

  // The same code swap as the dashboard's (cloud.js githubCodeForToken): GitHub sometimes makes it wait (a 429), so it
  // is asked again a few times before the person is told anything.
  const { tok, status } = await githubCodeForToken(env, code);
  // What GitHub answered is for the log. The person gets a page in plain words
  // that says what to do (signin-trouble.js): GitHub's own answer, such as the
  // JSON of a 429, means nothing to someone who only pressed "Sign in".
  if (!tok || tok.error || !tok.access_token) {
    const trouble = githubTrouble({ status, tok });
    console.warn(troubleLog('github', trouble, { status, tok }));
    await noteProblem(env, { kind: 'signin_not_finished', repo: state?.repo, detail: `github_${trouble.code}` });   // the problem tally (problems.js)
    return html(troubleBody(trouble, { origin: state.origin }), trouble.status);
  }

  if (state.keep === 'server') return ownerSignedIn(env, state, tok);

  // The old way, kept for older editor files: the site is handed the GitHub
  // token itself (kiln-token) and a refresh id (kiln-sid, /auth/refresh).
  // A Cloud site's address belongs to its repository alone, and anyone can
  // register an address for a trial. So a GitHub sign-in is handed only to an
  // address whose repository this person may change; otherwise a stranger's
  // trial address could collect a site owner's GitHub access.
  // On Kiln Cloud it has ended for customers' sites: every one of them has editor files from after 0.5.0, whose sign-in
  // never hands the token to the page. It is left for the addresses the service itself lists (ALLOWED_ORIGINS).
  if (env.kiln_cloud && !listedByHand(env, state.origin)) {
    return html(`<h1>This site needs a newer Kiln first</h1>
      <p>You signed in with GitHub, and nothing was shared with <strong>${esc(state.origin)}</strong>. The Kiln files on this site are from
      before version 0.5.0, and signing in to them this way has ended.</p>
      <p>If this is your site, open the site in your Kiln dashboard, choose Settings and press Update Kiln. Then sign in again here.</p>
      <p><a class="btn" href="${esc(dashboardPlace(env).dash)}">Open the Kiln dashboard</a></p>`, 403);
  }
  const bound = await repoForOrigin(env, state.origin);
  const may = bound === null ? 'yes' : await userPushAnswer(tok.access_token, bound, { fresh: true });
  // GitHub did not say (it is busy, or asks everyone to wait): that is said, and nobody is told the site is not theirs.
  if (may === 'unsure') return githubDidNotAnswerPage(state.origin, bound);
  if (may !== 'yes') {
    return html(`<h1>This site is not yours to sign in to</h1>
      <p>You signed in with GitHub, but your account cannot change the repository behind
      <strong>${esc(state.origin)}</strong>, so Kiln did not sign you in there. If you
      followed a link someone sent you, nothing was shared with that site.</p>`, 403);
  }

  const frag = new URLSearchParams({ 'kiln-token': tok.access_token });
  if (tok.expires_in) frag.set('kiln-exp', String(Date.now() + tok.expires_in * 1000));
  if (tok.refresh_token) {
    const sid = crypto.randomUUID();
    await env.KILN.put(`sid:${sid}`, JSON.stringify({ refresh_token: tok.refresh_token }),
      { expirationTtl: 180 * 24 * 3600 });
    frag.set('kiln-sid', sid);
  }
  return Response.redirect(`${state.origin}${state.returnTo}#${frag}`, 302);
}

/**
 * May a sign-in for `repo` be handed to `origin`? An address Kiln Cloud lists
 * for a repository (or that this instance maps by hand) belongs to that
 * repository alone. An address on the operator's own static list has no
 * repository of its own and is trusted as before.
 */
async function originServesRepo(env, origin, repo) {
  const bound = await repoForOrigin(env, origin);
  if (bound === null) return true;
  if (String(bound).toLowerCase() === String(repo).toLowerCase()) return true;
  return sameOnRecord(env, bound, repo);
}

async function authRefresh(request, env) {
  const { sid } = await request.json().catch(() => ({}));
  if (!sid) return json({ error: 'missing sid' }, 400);
  const sess = await env.KILN.get(`sid:${sid}`, 'json');
  if (!sess) return json({ error: 'unknown session' }, 401);

  const creds = await env.KILN.get('app:creds', 'json');
  const { tok } = await askForToken(env, creds, { grant_type: 'refresh_token', refresh_token: sess.refresh_token }, { once: true });
  // GitHub turned the service away, or did not answer: that says nothing about the sign-in, so it stands and is asked for again.
  if (!tok.error && !tok.access_token) return json({ error: 'refresh_unavailable' }, 503);
  if (tok.error || !tok.access_token) {
    await env.KILN.delete(`sid:${sid}`);
    return json({ error: 'refresh_failed', detail: tok.error_description || tok.error }, 401);
  }
  if (tok.refresh_token) {
    await env.KILN.put(`sid:${sid}`, JSON.stringify({ refresh_token: tok.refresh_token }),
      { expirationTtl: 180 * 24 * 3600 });
  }
  return json({ token: tok.access_token, exp: tok.expires_in ? Date.now() + tok.expires_in * 1000 : null });
}

async function authLogout(request, env) {
  // An owner session is ended by its id alone: having the id is what signing
  // in gave, and ending it can only take access away.
  const id = request.headers.get('X-Kiln-Session') || '';
  // An invited editor's has the same shape and is kept under a name of its own.
  if (OWNER_SESSION_RE.test(id)) await Promise.all([env.KILN.delete(`osess:${id}`), env.KILN.delete(`esess:${id}`)]);
  // The old way, kept for older editor files.
  const { sid } = await request.json().catch(() => ({}));
  if (sid) await env.KILN.delete(`sid:${sid}`);
  return json({ ok: true });
}

// ─── Owner sessions ──────────────────────────────────────────────────────────
// An owner's GitHub sign-in stays here. The site holds only a session id (as
// an invited editor does) and sends it as X-Kiln-Session; the worker keeps the
// GitHub token and its refresh token, and uses them for that one repository:
//
//   osess:<64 hex>  { v: 1, token, token_exp, refresh_token, login, uid, repo,
//                     rid, origin, created }   (TTL 180 days from `created`)
//
// A script on the owner's site can then use the session only from that site,
// only on that repository, and only through this worker; it can never read a
// GitHub token that works on every repository the person can change.

// owner/name, and neither part only dots (`..` would climb out of /repos/).
const REPO_RE = /^(?!\.\.?\/)[\w.-]+\/(?!\.\.?$)[\w.-]+$/;
const OWNER_SESSION_RE = /^[a-f0-9]{64}$/;
const OWNER_SESSION_DAYS = 180;
// The owner of a site whose files Kiln keeps (keeps.js) has no GitHub account.
// Their owner session carries no GitHub token:
//
//   osess:<64 hex>  { v: 1, kept: true, account_id, login, email, repo, rid,
//                     origin, created }   (30 days from `created`)
//
// `login` is the person's name. POST /cloud/sites/editor makes it, nothing
// renews it, and it stands only while that account's site row does. It reaches
// its one repository with the app's installation token, and nothing else.
const KEPT_SESSION_DAYS = 30;
const isKeptSession = (sess) => !!sess && sess.v === 1 && sess.kept === true && typeof sess.token !== 'string'
  && typeof sess.account_id === 'string' && typeof sess.repo === 'string';
const isOwnerRecord = (sess) => !!sess && sess.v === 1 && (typeof sess.token === 'string' || isKeptSession(sess));
const OWNER_RENEW_MS = 5 * 60 * 1000;   // renew a token this close to running out
const owners = new WeakMap();            // request → { id, sess }, set once by routeRequest
const endedSignIns = new WeakSet();      // requests whose owner session GitHub stopped accepting

const SIGNIN_ENDED = 'Your sign-in to GitHub has ended. Sign in again to keep editing.';
const OWNER_ORIGIN = 'This sign-in belongs to another site address, so it cannot be used here. Sign in again on this site.';
const OWNER_SCOPE = 'This sign-in is for one repository only, and this request is for something else, so Kiln did not send it to GitHub.';
const ORIGIN_OFF = 'Editing through Kiln is switched off for this site address, so nothing was sent to GitHub.';
const GITHUB_UNREACHABLE ='Kiln could not reach GitHub just now. Wait a moment and try again.';

const KEPT_SIGNIN_ENDED = 'Your sign-in has ended. Press Edit site on your Kiln account page to keep editing.';
const KEPT_ORIGIN = 'This sign-in belongs to another site address, so it cannot be used here. Press Edit site on your Kiln account page.';
const KEPT_NOT_CHECKED = 'Kiln could not check your site just now. Wait a moment and try again.';
const PLAN_ENDED_NO_PUBLISH = "This site's Kiln plan has ended, so nothing can be published through Kiln until it is renewed.";

function signinEnded(sess = null) { return json({ error: isKeptSession(sess) ? KEPT_SIGNIN_ENDED : SIGNIN_ENDED, code: 'signin_ended' }, 401); }
function sameName(a, b) { return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase(); }
function ownerSessionEnds(sess) { return (Number(sess.created) || 0) + (isKeptSession(sess) ? KEPT_SESSION_DAYS : OWNER_SESSION_DAYS) * 86400 * 1000; }
function newOwnerSessionId() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

function badRepoPage() {
  return html(`<h1>The site did not say which repository it is</h1>
    <p>Kiln needs the site's repository, written as <code>owner/name</code>, to sign you in to it.
    Check <code>repo</code> in the site's <code>kiln-config.js</code>, then try again.</p>`, 400);
}
// GitHub was asked whether this person may change the site's repository and did not answer: a page that says so and sends them back to try again.
function githubDidNotAnswerPage(origin, repo) {
  console.warn(JSON.stringify({ evt: 'signin_github_silent', origin, repo }));
  return html(troubleBody(GITHUB_DID_NOT_ANSWER, { origin }), GITHUB_DID_NOT_ANSWER.status);
}
function notYoursPage(origin) {
  return html(`<h1>This site is not yours to sign in to</h1>
      <p>You signed in with GitHub, but your account cannot change the repository behind
      <strong>${esc(origin)}</strong>, so Kiln did not sign you in there. If you
      followed a link someone sent you, nothing was shared with that site.</p>`, 403);
}

/**
 * What a GitHub token may do on one repository: { push, id } or null when
 * GitHub does not say (a token it does not accept, a repository it cannot
 * see). `fresh` only for a token issued in this very request (ghWithNewToken).
 */
async function repoAccess(token, repo, { fresh = false } = {}) {
  try {
    const r = fresh
      ? await ghWithNewToken(`${GH}/repos/${repo}`, token)
      : await fetch(`${GH}/repos/${repo}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    // `unsure`: GitHub did not answer (signin-trouble.js githubSilent). It may not push all the same, and a sign-in says why.
    if (!r || !r.ok) return githubSilent(r) ? { push: false, id: null, unsure: true } : null;
    const j = await r.json();
    const p = j.permissions || {};
    return { push: !!(p.push || p.admin || p.maintain), id: Number.isInteger(j.id) ? j.id : null };
  } catch { return { push: false, id: null, unsure: true }; }
}

async function githubUser(token) {
  try {
    const r = await fetch(`${GH}/user`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    if (!r.ok) return null;
    const u = await r.json();
    return u && typeof u.login === 'string' ? u : null;
  } catch { return null; }
}

async function createOwnerSession(env, { token, tokenExp, refreshToken, login, uid, repo, rid, origin }) {
  const id = newOwnerSessionId();
  const created = Date.now();
  const sess = {
    v: 1, token, token_exp: Number.isFinite(tokenExp) ? tokenExp : null, refresh_token: refreshToken || null,
    login, uid: Number.isInteger(uid) ? uid : null, repo, rid: Number.isInteger(rid) ? rid : null, origin, created,
  };
  await env.KILN.put(`osess:${id}`, JSON.stringify(sess), { expirationTtl: OWNER_SESSION_DAYS * 86400 });
  return { id, exp: ownerSessionEnds(sess) };
}

/** An owner session for the owner of a site whose files Kiln keeps: no GitHub token in it, and 30 days. */
async function createKeptSession(env, { accountId, login, email, repo, rid, origin }) {
  const id = newOwnerSessionId();
  const sess = { v: 1, kept: true, account_id: accountId, login, email: email || null, repo, rid: Number.isInteger(rid) ? rid : null, origin, created: Date.now() };
  await env.KILN.put(`osess:${id}`, JSON.stringify(sess), { expirationTtl: KEPT_SESSION_DAYS * 86400 });
  return { id, exp: ownerSessionEnds(sess) };
}

/**
 * The address a newly signed-in owner is sent to. The small file every visitor
 * loads reads the session from the fragment, and reads the name with
 * decodeURIComponent, so a space in a name is written %20 and never "+".
 */
function ownerArrival(origin, returnTo, { id, login, exp }) {
  const frag = new URLSearchParams({ 'kiln-owner': id, 'kiln-login': login, 'kiln-exp': String(exp) });
  return `${origin}${returnTo}#${String(frag).replace(/\+/g, '%20')}`;
}

/**
 * The session half of POST /cloud/sites/editor. cloud.js has already checked
 * whose site it is, that Kiln keeps its files, that it is up and that it may
 * be edited. Here the repository's id is read with the app's installation
 * token, the name is put on record as that repository (as a GitHub sign-in
 * does), and the session is made. `returnTo` is the page of the site the
 * person lands on (the sign-in page unless they came from another). Answers { url, exp }, or null when the
 * repository could not be read or its name is on record as another one.
 */
async function keptEditorSession(env, { accountId, name, email, repo, origin, returnTo = '/kiln' }) {
  if (!accountId || !name || !REPO_RE.test(String(repo || ''))) return null;
  let site = '';
  try { site = new URL(origin).origin; } catch { return null; }
  let token = null;
  try { token = await installationToken(env, repo); } catch { token = null; }
  if (!token) return null;
  const access = await repoAccess(token, repo);
  if (!access || access.id === null) return null;
  if (!(await admitRepo(env, repo, { id: access.id, name: repo }))) return null;
  const { id, exp } = await createKeptSession(env, { accountId, login: name, email, repo, rid: access.id, origin: site });
  const back = typeof returnTo === 'string' && returnTo.startsWith('/') ? returnTo : '/kiln';
  return { url: ownerArrival(site, back, { id, login: name, exp }), exp };
}

/** Write a session back (a renewed token) without moving the day it ends. */
async function rewriteOwnerSession(env, id, sess) {
  const expiration = Math.floor(ownerSessionEnds(sess) / 1000);
  const soonest = Math.floor(Date.now() / 1000) + 60;   // KV's shortest lifetime
  await env.KILN.put(`osess:${id}`, JSON.stringify(sess), { expiration: Math.max(expiration, soonest) });
}

/** The owner session this request names has ended: remove it, and say so whatever the route answers. */
async function endOwnerSession(env, request, owner) {
  await env.KILN.delete(`osess:${owner.id}`);
  endedSignIns.add(request);
}

/**
 * Ask GitHub for a new token with a refresh token. { tok } on success,
 * { ended: true } when GitHub says no, { unavailable: true } when GitHub
 * could not be asked (then nothing is ended: the next request tries again).
 */
async function refreshAtGitHub(env, refreshToken) {
  const creds = await env.KILN.get('app:creds', 'json');
  if (!creds) return { unavailable: true };
  const { tok } = await askForToken(env, creds, { grant_type: 'refresh_token', refresh_token: refreshToken }, { once: true });
  if (!tok.error && !tok.access_token) return { unavailable: true };   // turned away, or no answer: nothing about this sign-in
  if (!tok || tok.error || !tok.access_token) return { ended: true };
  return { tok };
}

const OWNER_LOOK_AGAIN_MS = [0, 250, 750, 1500];

/**
 * The session with a token that is good for at least five more minutes, or
 * { refuse } when the sign-in has ended (or GitHub cannot be asked just now).
 */
async function freshOwnerSession(env, id, sess) {
  if (isKeptSession(sess)) return { sess };   // no GitHub token to renew: it stands until its 30 days are over
  if (!sess.token_exp || sess.token_exp - Date.now() > OWNER_RENEW_MS) return { sess };
  const end = async () => { await env.KILN.delete(`osess:${id}`); return { refuse: signinEnded() }; };
  if (!sess.refresh_token) return end();
  const r = await refreshAtGitHub(env, sess.refresh_token);
  if (r.unavailable) return { refuse: json({ error: GITHUB_UNREACHABLE, code: 'github_unreachable' }, 503) };
  if (r.ended) {
    // A refresh token works once. Two requests at the same moment both try
    // it; the one that lost finds the token the other one stored.
    // That one may still be on its way into the store, so it is looked for a few times. Ended at the first look, two tabs
    // that woke together after eight hours signed their owner out, and the new token was deleted with the old.
    for (const wait of OWNER_LOOK_AGAIN_MS) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      const now = await env.KILN.get(`osess:${id}`, 'json');
      if (!now) break;
      if (now.token !== sess.token && (!now.token_exp || now.token_exp - Date.now() > OWNER_RENEW_MS)) return { sess: now };
    }
    return end();
  }
  const next = {
    ...sess,
    token: r.tok.access_token,
    token_exp: r.tok.expires_in ? Date.now() + r.tok.expires_in * 1000 : null,
    refresh_token: r.tok.refresh_token || sess.refresh_token,
  };
  await rewriteOwnerSession(env, id, next);
  return { sess: next };
}

/**
 * The osess: record a request's session id names, read from KV once for the
 * request: the limiter asks whose count the request goes on (realSession), and
 * ownerSessionFor asks the same record a moment later.
 */
const ownerRecords = new WeakMap();   // request → Promise of the record (or null)
function ownerRecord(request, env, id) {
  if (!ownerRecords.has(request)) ownerRecords.set(request, env.KILN.get(`osess:${id}`, 'json'));
  return ownerRecords.get(request);
}

/**
 * The one answer to "is an owner asking, and with which GitHub token?" for a
 * request that names a session in X-Kiln-Session:
 *   null       the id names no owner session (it may be an invited editor's)
 *   { refuse } the session has ended, or is used from another address
 *   { id, sess } an owner session from its own address, its token good for now
 * routeRequest asks it once per request; requirePush and the /gh/* proxy use
 * what it found. The old way (a GitHub token in Authorization) is still taken
 * where no owner session is named (askingToken).
 */
async function ownerSessionFor(request, env) {
  const id = request.headers.get('X-Kiln-Session') || '';
  if (!OWNER_SESSION_RE.test(id)) return null;
  const sess = await ownerRecord(request, env, id);
  if (!isOwnerRecord(sess)) return null;
  const kept = isKeptSession(sess);
  if (ownerSessionEnds(sess) < Date.now()) { await env.KILN.delete(`osess:${id}`); return { refuse: signinEnded(sess) }; }
  const origin = request.headers.get('Origin') || '';
  if (!origin || origin !== sess.origin) {
    // A site's session used from another address: the security log (security-log.js) counts it for the session's site.
    await noteSecurity(env, { kind: 'cross_account', repo: typeof sess.repo === 'string' ? sess.repo : null, detail: 'other_site' });
    return { refuse: json({ error: kept ? KEPT_ORIGIN : OWNER_ORIGIN, code: 'owner_origin' }, 403) };
  }
  if (kept) return keptSessionFor(env, id, sess, origin);
  if (!(await originAllowed(env, origin))) return { refuse: json({ error: ORIGIN_OFF, code: 'origin_refused' }, 403) };
  const fresh = await freshOwnerSession(env, id, sess);
  if (fresh.refuse) return fresh;
  return { id, sess: fresh.sess };
}

/**
 * A kept session, used from its own address. Its site must still stand: that
 * account's row for that repository, with `kept` set (keeps.js, a yes
 * remembered for a minute). When the row is gone the session is removed and
 * the person is told they are signed out. An address whose plan has ended
 * still passes, so the site can be read: ownerProxy and requirePush refuse
 * whatever would change something. Nothing is renewed at GitHub.
 */
async function keptSessionFor(env, id, sess, origin) {
  const stands = await keptStands(env, sess);
  if (stands === null) return { refuse: json({ error: KEPT_NOT_CHECKED, code: 'try_again' }, 503) };
  if (!stands) { await env.KILN.delete(`osess:${id}`); return { refuse: signinEnded(sess) }; }
  if (!(await originAllowed(env, origin))) {
    const standing = (await repoPlanEnded(env, sess.repo)) ? await cloudOriginStanding(env, origin) : null;
    if (!(standing && standing.known)) return { refuse: json({ error: ORIGIN_OFF, code: 'origin_refused' }, 403) };
  }
  const fresh = await freshOwnerSession(env, id, sess);
  return fresh.refuse ? fresh : { id, sess: fresh.sess };
}

/** Is `repo` the one repository a kept session is for? By its name only: nobody but Kiln can rename it. */
async function keptRepoIs(env, sess, repo) {
  return REPO_RE.test(String(repo || '')) && sameName(sess.repo, repo) && !(await answersAsAnother(env, repo, sess.rid));
}

/** Is `repo` the repository this owner session is for (by name, or by GitHub's id after a rename)? */
async function ownerRepoMatches(env, sess, repo) {
  if (!REPO_RE.test(String(repo || ''))) return false;
  if (!(sameName(sess.repo, repo) || await sameOnRecord(env, sess.repo, repo))) return false;
  return !(await answersAsAnother(env, repo, sess.rid));
}

/**
 * The GitHub token a request proves ownership with, for `repo`:
 *   { token, owner } from an owner session for that repository, or
 *   { token, owner: null } from Authorization (the old way, kept for older editor files),
 *   null when there is neither (or the session is for another repository).
 */
async function askingToken(request, env, repo) {
  const owner = owners.get(request);
  // A kept session has no GitHub token: for its own repository the answer is { kept: true }, and GitHub is not asked.
  if (owner && isKeptSession(owner.sess)) return (await keptRepoIs(env, owner.sess, repo)) ? { token: null, owner, kept: true } : null;
  if (owner) return (await ownerRepoMatches(env, owner.sess, repo)) ? { token: owner.sess.token, owner } : null;
  const auth = (request.headers.get('Authorization') || '').replace(/^(token|Bearer)\s+/i, '');
  return auth ? { token: auth, owner: null } : null;
}

/**
 * Finish a keep=server sign-in: the repository must be a real owner/name,
 * the site's address must belong to it, and the person must be able to change
 * it. Then the token stays here and the site gets an owner session.
 */
async function ownerSignedIn(env, state, tok) {
  const repo = String(state.repo || '');
  if (!REPO_RE.test(repo)) return badRepoPage();
  if (!(await originServesRepo(env, state.origin, repo))) return notYoursPage(state.origin);
  const access = await repoAccess(tok.access_token, repo, { fresh: true });
  if (access?.unsure) return githubDidNotAnswerPage(state.origin, repo);
  if (!access || !access.push) return notYoursPage(state.origin);
  // As requirePush does: the name is put on record as this repository, and a
  // name on record as a different one, with a site's things under it, is refused.
  if (access.id !== null && !(await admitRepo(env, repo, { id: access.id, name: repo }))) {
    return html(`<h1>This repository name has changed hands</h1><p>${esc(REPO_CHANGED)}</p>`, 403);
  }
  const user = await githubUser(tok.access_token);
  if (!user) return html('<h1>GitHub did not say who you are</h1><p>Go back to your site and sign in again.</p>', 502);
  const { id, exp } = await createOwnerSession(env, {
    token: tok.access_token,
    tokenExp: tok.expires_in ? Date.now() + tok.expires_in * 1000 : null,
    refreshToken: tok.refresh_token,
    login: user.login, uid: user.id, repo, rid: access.id, origin: state.origin,
  });
  return Response.redirect(ownerArrival(state.origin, state.returnTo, { id, login: user.login, exp }), 302);
}

/** GET /auth/session: who this owner session is, or 401 when it is not one (any more). */
async function authSession(request, env) {
  const owner = await ownerSessionFor(request, env);
  if (!owner) return json({ error: 'You are not signed in on this site.', code: 'signin_ended' }, 401);
  if (owner.refuse) return owner.refuse;
  // Whether the editor may offer forms on this site (forms.js formsForOwner). Said only when it may: while FORMS is
  // off nothing is read for it and the answer is what it always was, so the editor is what it always was.
  const forms = await formsForOwner(env, owner.sess, isKeptSession(owner.sess));
  return json({ ok: true, role: 'owner', login: owner.sess.login, repo: owner.sess.repo, exp: ownerSessionEnds(owner.sess), ...(isKeptSession(owner.sess) ? { kept: true } : {}), ...(forms ? { forms: true } : {}) });
}

/**
 * POST /auth/adopt { token, sid?, repo }: an owner signed in the old way,
 * with the GitHub token in the browser, is moved to an owner session without
 * signing in again. The token is checked once at GitHub (it is not new, so
 * no waiting for it); the refresh token moves over from sid:<sid>.
 */
async function authAdopt(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin || !(await originAllowed(env, origin))) return json({ error: 'This site address may not use this sign-in service.', code: 'origin_refused' }, 403);
  const body = await request.json().catch(() => null);
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  const repo = body && typeof body.repo === 'string' ? body.repo : '';
  const sid = body && typeof body.sid === 'string' ? body.sid : '';
  if (!token || token.length > 512 || !REPO_RE.test(repo)) return json({ error: 'The request did not name a sign-in and a repository.', code: 'bad_request' }, 400);
  if (!(await originServesRepo(env, origin, repo))) {
    await noteSecurity(env, { kind: 'cross_account', repo, detail: 'origin_repo' });   // the security log (security-log.js)
    return json({ error: OWNER_ORIGIN, code: 'owner_origin' }, 403);
  }
  const user = await githubUser(token);
  if (!user) return signinEnded();
  const access = await repoAccess(token, repo);
  if (access?.unsure) return json({ error: 'GitHub did not answer just now, so Kiln could not keep the sign-in. Nothing is wrong with your account or the site. Try again in a few minutes.', code: 'github_silent' }, 503);
  if (!access || !access.push) return json({ error: 'Your GitHub account cannot change this site’s repository, so Kiln did not keep the sign-in.', code: 'forbidden' }, 403);
  if (access.id !== null && !(await admitRepo(env, repo, { id: access.id, name: repo }))) return json({ error: REPO_CHANGED, code: 'repo_changed' }, 403);
  let refreshToken = null;
  if (sid && /^[\w-]{1,64}$/.test(sid)) {
    const old = await env.KILN.get(`sid:${sid}`, 'json');
    if (old && typeof old.refresh_token === 'string') refreshToken = old.refresh_token;
  }
  // GitHub does not say when an old token runs out. With a refresh token it is
  // renewed on first use, which also proves the refresh token is good; without
  // one it is used until GitHub stops accepting it.
  const { id, exp } = await createOwnerSession(env, {
    token, tokenExp: refreshToken ? Date.now() : null, refreshToken,
    login: user.login, uid: user.id, repo, rid: access.id, origin,
  });
  if (refreshToken) await env.KILN.delete(`sid:${sid}`);
  return json({ ok: true, session: id, login: user.login, exp });
}

// ─── Access control ──────────────────────────────────────────────────────────

/**
 * True if the bearer GitHub token has push access to the repo (the site owner).
 *
 * GitHub's answer also carries the repository's id, which never changes. With
 * `env` given, that id is put on record for the name, and a name that is on
 * record as a DIFFERENT repository with people stored under it is refused:
 * push access to whatever now answers to an old name is not ownership of the
 * site that used to have it (KLR-08). See "Repository identity" below.
 */
async function requirePush(request, repo, env) {
  if (!repo || !REPO_RE.test(repo)) return false;
  // From an owner session for this repository, or the old way (Authorization).
  const asking = await askingToken(request, env, repo);
  if (!asking) return false;
  if (asking.kept) return keptMayChange(request, env, repo, asking.owner.sess);
  const { answer } = await pushAnswer(env, repo, asking.token);
  if (answer === 'ended' && asking.owner) { await endOwnerSession(env, request, asking.owner); return false; }
  if (answer === 'no') { pushDenied.add(request); return false; }
  if (answer === 'changed') { pushRefusal.set(request, REPO_CHANGED); return false; }
  return answer === 'yes';
}

/**
 * requirePush's question to GitHub, asked with a person's own GitHub token:
 * may they push to `repo`? One of
 *   'yes'      they may, and the name is still the repository it was (admitRepo)
 *   'no'       GitHub answered, and they may not
 *   'changed'  they may, but the name is now another repository than the one
 *              whose things are stored under it (KLR-08)
 *   'ended'    GitHub turned the token down (401)
 *   'failed'   GitHub answered with any other refusal or failure; `status` is its
 *              status and `headers` its headers (a refusal for GitHub's own rate
 *              limit is told by them: signin-trouble.js githubSilent)
 * A 'yes' carries `seen`, GitHub's word on the repository ({ id, name }), when
 * GitHub sent its id. With `admit: false` the name is not put on record here
 * and 'changed' is never answered: the caller settles which name the
 * repository's things are filed under first, and admits that one itself (the
 * dashboard's People, cloud.js peopleSite, with peopleName below).
 * A fetch that throws is not caught: the caller decides. The editor's People
 * routes ask it through requirePush, the dashboard's through cloud.js.
 */
async function pushAnswer(env, repo, token, { admit = true } = {}) {
  const res = await fetch(`${GH}/repos/${repo}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA },
  });
  if (res.status === 401) return { answer: 'ended', status: 401 };
  if (!res.ok) return { answer: 'failed', status: res.status, headers: res.headers };
  const info = await res.json();
  if (!info.permissions?.push) return { answer: 'no', status: res.status };
  let seen = null;
  if (env && Number.isInteger(info.id)) {
    seen = { id: info.id, name: typeof info.full_name === 'string' ? info.full_name : repo };
    if (admit && !(await admitRepo(env, repo, seen))) return { answer: 'changed', status: res.status };
  }
  return { answer: 'yes', status: res.status, seen };
}

// Why requirePush said no, when the reason is worth telling the person asking.
const pushRefusal = new WeakMap();
const pushRefusalCode = new WeakMap();   // its code, when that is not 'repo_changed'
// The requests GitHub answered about, saying this signed-in person cannot push to the repository.
const pushDenied = new WeakSet();

/**
 * requirePush for a kept session on its own repository (askingToken has held
 * it to that one): yes, and GitHub is not asked, because there is no person's
 * token to ask with. A plan that has ended says no, as it does for an invited
 * editor, and the name is put on record as this repository as requirePush does.
 */
async function keptMayChange(request, env, repo, sess) {
  if (await repoPlanEnded(env, sess.repo)) { pushRefusal.set(request, PLAN_ENDED_NO_PUBLISH); pushRefusalCode.set(request, 'plan_ended'); return false; }
  if (Number.isInteger(sess.rid) && !(await admitRepo(env, repo, { id: sess.rid, name: sess.repo }))) { pushRefusal.set(request, REPO_CHANGED); return false; }
  return true;
}
const REPO_CHANGED = 'This name now belongs to a different repository than the one these people were added to, so their list is not shown or changed here. If the repository was renamed or moved, set repo in kiln-config.js to its current owner/name. If it was deleted and made again, run kiln doctor: it says how to start a new list.';

/** The answer to an owner request that requirePush turned down. */
async function forbidden(request, env, repo) {
  const why = pushRefusal.get(request);
  // GitHub answered that this sign-in cannot change the repository: a reach for a site that is not the
  // asker's (security-log.js). No sign-in, GitHub not answering or refusing the check, and a sign-in
  // that has ended are not that, and write nothing: the operator's alert is sent on these lines.
  if (!why && pushDenied.has(request)) await noteSecurity(env, { kind: 'cross_account', repo, detail: 'no_push' });
  return json(why ? { error: why, code: pushRefusalCode.get(request) || 'repo_changed' } : { error: 'forbidden' }, 403);
}

/** Whether a file path is within an editor's granted paths. Empty / '**' = whole site. */
function pathInScope(filePath, paths) {
  const f = String(filePath).replace(/^\/+/, '');
  if (f.split('/').some(s => s === '..' || s === '.')) return false; // traversal is never in scope
  if (!Array.isArray(paths) || paths.length === 0) return true;
  if (paths.some(p => p === '' || p === '**' || p === '*')) return true;
  return paths.some(p => {
    const pre = String(p).replace(/^\/+/, '').replace(/\/+$/, '');
    return !pre || f === pre || f.startsWith(pre + '/');
  });
}

/**
 * May an editor with these pages add a picture at this path, though it is outside them? A picture put on a members page
 * is kept in members/files/, where only members can open it, and somebody who may edit one page of the area has to be
 * able to put it there. A new file only (`adds`): one that is there already is never written over this way.
 */
function memberPictureAllowed(filePath, paths, adds) {
  const m = /^((?:[^/]+\/)*members\/)files\/[^/]+$/.exec(String(filePath));
  if (!m || !adds || !pathInScope(filePath, ['']) || editorFileKind(filePath) !== 'image' || !Array.isArray(paths)) return false;
  return paths.some(p => `${String(p).replace(/^\/+/, '').replace(/\/+$/, '')}/`.startsWith(m[1]));
}

/** Normalize the `paths` field from the People form into a clean prefix array. */
function normalizePaths(paths) {
  let arr = paths;
  if (typeof arr === 'string') arr = arr.split(',');
  if (!Array.isArray(arr)) return [''];
  arr = arr.map(p => String(p).trim().replace(/^\/+/, '').replace(/\/+$/, '')).filter(Boolean).slice(0, 50);
  return arr.length ? arr : [''];
}

// Exported for unit tests (test/worker.test.js); the Workers runtime uses only the default export.
// (Functions only: the runtime refuses to start a worker with any other kind of named export.)
export { pathInScope, isSensitivePath, normalizePaths, keyInScope, apiPageFilter, apiFieldsFor, apiPageCandidates, validateApiEdits, validateCommentInput, commentKey, normalizePagePath, validateSuggestionInput, suggestWriteViolation, validateAiAssist, aiHostBlocked, moveBounds };

// ─── Scheduled publishing ────────────────────────────────────────────────────
// sched:<id> → { repo, path, branch, content(b64), message, at, desc, by }
// A cron tick commits every due entry using the App installation token.

/**
 * Who a schedule is filed as. A kept owner is filed under their own name, with the account whose site it is, so the
 * change goes out as theirs. Somebody signed in with GitHub is filed with their GitHub name and number (`gh`): whether
 * they may still change the repository is asked again when it goes out (stillMayPush). Null when GitHub does not say who
 * they are: nothing is scheduled then, because nobody could ask later.
 */
async function schedAuthor(request, env, repo, actor) {
  if (actor.kept) return { by: actor.kept.name, byEmail: actor.kept.email || undefined, admin: true, kept: actor.kept.account_id };
  if (!actor.admin) return { by: actor.name, byEmail: actor.email, admin: false };
  const asking = await askingToken(request, env, repo), sess = asking?.owner?.sess;
  let gh = Number.isInteger(sess?.uid) && typeof sess.login === 'string' && sess.login ? { id: sess.uid, login: sess.login } : null;
  if (!gh && asking?.token) {
    try {
      const r = await fetch(`${GH}/user`, { headers: { Authorization: `Bearer ${asking.token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
      const u = r.ok ? await r.json() : null;
      if (u && Number.isInteger(u.id) && typeof u.login === 'string') gh = { id: u.id, login: u.login };
    } catch { /* said below */ }
  }
  return gh ? { by: actor.name, byEmail: actor.email, admin: true, gh } : null;
}

/**
 * May a publish be scheduled for this repository, filed under `home`? Null, or the answer that says why not. On Kiln
 * Cloud it has to be a site there whose plan has not ended (a service somebody runs themselves has no list of sites),
 * and a site holds so many at a time.
 */
async function scheduleRefused(env, repo, home, names) {
  if (env.kiln_cloud && !listedByName(repo) && !listedByName(home)) {
    if (await repoPlanEnded(env, repo) || await repoPlanEnded(env, home)) return json({ error: PLAN_ENDED_NO_PUBLISH, code: 'plan_ended' }, 403);
    let row;
    try { row = await env.kiln_cloud.prepare('SELECT id FROM sites WHERE lower(repo) IN (lower(?), lower(?)) LIMIT 1').bind(String(repo), String(home)).first(); }
    catch { return json({ error: 'This cannot be scheduled right now. Please try again in a minute.', code: 'try_again' }, 503); }
    if (!row) return json({ error: 'Publishing at a set time needs a site on Kiln Cloud, and this repository is not one of them.', code: 'not_on_cloud' }, 403);
  }
  if (kvKeptLight(env)) return null;   // one owner's own service: a listing for every schedule is not worth it there
  const mine = new Set([repo, home, ...names]);
  if ((await schedulesNoted(env)).all.filter(s => mine.has(s.repo)).length >= SCHEDULES_A_SITE) {
    return json({ error: `This site already has ${SCHEDULES_A_SITE} changes waiting to be published, which is the most it can hold. Cancel one, or wait until one has gone out.`, code: 'too_many_waiting' }, 409);
  }
  return null;
}
const WHO_IS_IT = 'GitHub did not say who you are just now, so nothing was scheduled. Please try again in a minute.';
/** The author's address on a scheduled change: a kept owner's own, and the editors' shared one for everybody else. */
const schedEmail = (v) => (v && v.kept && v.byEmail) || EDITOR_COMMIT_EMAIL;

/**
 * An invited editor's session as the site's People list has that person now, or null when it opens nothing any more:
 * there is no such session, its time is up, or the person is not an editor on the list. What they may do is read from
 * the list, not from the day they signed in. So taking somebody off the list, or keeping them to other pages, holds
 * from the next request on, whether or not their sessions could be cleared away.
 */
async function editorSession(env, id) {
  const e = await env.KILN.get(`esess:${id}`, 'json');
  if (!e || (e.exp && e.exp < Date.now())) return null;
  if (e.role !== 'editor') return e;
  const p = (await getPeople(env, e.repo)).find(x => x.email === e.email);
  if (!p || p.role !== 'editor') return null;
  return { ...e, paths: p.paths || [''], keys: p.keys || [], features: p.features || null, mode: p.mode === 'suggest' || p.mode === 'review' ? p.mode : null };
}

async function authActor(request, env, repo) {
  // Either an admin's GitHub token (push access) or an editor session for this repo.
  const sess = request.headers.get('X-Kiln-Session');
  if (sess && /^[a-f0-9]{64}$/.test(sess)) {
    const e = await editorSession(env, sess);
    // A session is on a repository, not on a spelling: a site whose config
    // still has the name from before a rename or a transfer is the same site.
    // And not on a name either: if the name asked with now answers as another
    // repository than the session's, this is no session for it.
    if (e && (!e.exp || e.exp >= Date.now()) && e.role === 'editor' && (e.repo === repo || await sameOnRecord(env, e.repo, repo)) && !(await answersAsAnother(env, repo, e.rid)) && !(await repoPlanEnded(env, e.repo))) return { name: e.name, email: e.email, paths: e.paths || [''], keys: e.keys || [], mode: e.mode || null, features: e.features || null, admin: false };
  }
  if (await requirePush(request, repo, env)) {
    // The owner of a site whose files Kiln keeps is an admin like any owner.
    // `kept` says who they are, for what they schedule (schedAuthor).
    const owner = owners.get(request);
    // A change the service saves for the owner carries their name, as one they save with their own GitHub token does.
    const who = owner && owner.sess && typeof owner.sess.login === 'string' && owner.sess.login.trim() ? owner.sess.login.trim().slice(0, 60) : 'admin';
    if (owner && isKeptSession(owner.sess)) return { name: who, admin: true, kept: { account_id: owner.sess.account_id, name: owner.sess.login, email: owner.sess.email || null } };
    return { name: who, admin: true };
  }
  return null;
}

async function scheduleCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  if (body.source) return scheduleSourceCreate(request, env, body);
  const { repo, path, branch = 'main', edits, content, message, at, desc } = body;
  // Prefer field-level `edits` (re-applied against fresh source at fire time so
  // interim edits aren't clobbered). `content` (a full-page snapshot) is still
  // accepted for backward compatibility but is the lossy path.
  if (!repo || !path || (!edits && !content) || !at) return json({ error: 'missing fields' }, 400);
  if (edits && (!Array.isArray(edits) || edits.length > 500)) return json({ error: 'bad edits' }, 400);
  // The same rule as a content file's schedule: the name goes into a GitHub
  // address and a commit, so nothing that could add to either.
  if (typeof branch !== 'string' || branch.includes('..') || !/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'forbidden' }, 403);
  // The owner of a site whose files Kiln keeps: what they schedule is written
  // with the service's own token, so it is held to what their /gh proxy writes.
  if (actor.kept && !keptFileWriteAllowed(path)) return json({ error: KEPT_FILE_NOT_SCHEDULED, code: 'kept_file' }, 403);
  // A schedule fires as a DIRECT commit (runDueSchedules, installation token) —
  // letting a suggest-mode editor schedule would sidestep the proxy's
  // suggest guard entirely. Same door, same lock.
  if (!actor.admin && (actor.mode === 'suggest' || actor.mode === 'review')) {
    return json({ error: actor.mode === 'review' ? 'review-mode: comment-only access' : 'suggest-mode: publish goes through suggestions' }, 403);
  }
  if (!actor.admin && (isSensitivePath(path) || !pathInScope(path, actor.paths))) {
    return json({ error: 'outside your editing scope' }, 403);
  }
  // The Schedule grant, held here as well as in the editor's menu.
  if (!hasGrant(actor, 'schedule')) return grantRefusal('schedule');
  // Content guard for non-admin editors: scheduled field edits are re-applied
  // raw against live source at fire time (runDueSchedules → applyEdits), so
  // sanitize them at creation. Reject any executable markup in a field's HTML,
  // and refuse full-page `content` snapshots from editors (they can't be diffed
  // safely — editors schedule field-level `edits`, which the UI always sends).
  if (!actor.admin) {
    // The fragment check below reads markup the way an HTML page is parsed; a
    // file served as XML (.xhtml, .svg, …) would read the same bytes differently.
    if (!isHtmlPath(path)) return json({ error: 'editors can only schedule edits to HTML pages' }, 403);
    if (content && !edits) return json({ error: 'editors must schedule field edits, not a full page' }, 403);
    // Section scope: every scheduled edit names one of the editor's parts.
    // When it fires, the whole page is held to those parts again (runDueSchedules).
    if (hasSectionLimit(actor.keys) && Array.isArray(edits)) {
      const out = edits.find(e => !e || typeof e.key !== 'string' || !keyInScope(e.key, actor.keys));
      if (out) return sectionRefused(scheduledKeyRefusal(String(out?.key ?? '')), path);
    }
    if (Array.isArray(edits)) {
      let judge = null;
      for (const e of edits) {
        if (e && e.html !== undefined) {
          let bad = checkFragment(e.html);
          if (bad) { judge ||= overWhatStands(await pageNow(env, repo, path, branch)); bad = judge(e); }   // a part of the site's own may hold a film or a form
          if (bad) return json({ error: 'scheduled edit contains disallowed markup', detail: bad }, 403);
        }
      }
    }
  }
  const when = Date.parse(at);
  if (!when || when < Date.now() - 60000 || when > Date.now() + 366 * 24 * 3600 * 1000) {
    return json({ error: 'bad time' }, 400);
  }
  const id = crypto.randomUUID().replaceAll('-', '');
  // Filed under the name the repository's things are under, which is not
  // always the one this site's config has (a renamed repository).
  const { home, names } = await shelf(env, repo);
  const no = await scheduleRefused(env, repo, home, names);
  if (no) return no;
  const author = await schedAuthor(request, env, repo, actor);
  if (!author) return json({ error: WHO_IS_IT, code: 'try_again' }, 503);
  await putSchedule(env, `sched:${id}`,
    { repo: home, path, branch, edits: edits || null, content: edits ? null : content, message: message || 'Scheduled publish (via Kiln)', at: when, desc: desc || path, ...author },
    { expirationTtl: Math.ceil((when - Date.now()) / 1000) + 14 * 24 * 3600 });
  await noteCronWork(env, when);
  return json({ ok: true, id, at: when });
}

/**
 * A scheduled publish of content-file edits: POST /schedule { repo, branch?,
 * at, desc?, source: { adapter, file, edits } }. The same checks as
 * /source/commit now (who, which file, what kind of value), and again when it
 * fires: then the edits are applied to the file as it is at that moment, so
 * anything published meanwhile stays (an edit's `was` is not kept: the
 * schedule says what the field is to become, whatever it says then).
 */
async function scheduleSourceCreate(request, env, body) {
  const { repo, branch = 'main', at, desc, source } = body;
  if (!repo || !source || typeof source !== 'object' || !at) return json({ error: 'missing fields' }, 400);
  if (!/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'forbidden' }, 403);
  if (actor.kept && !keptFileWriteAllowed(source.file)) return json({ error: KEPT_FILE_NOT_SCHEDULED, code: 'kept_file' }, 403);   // as in scheduleCreate
  const v = validateSourceRequest({ file: source.file, edits: source.edits, adapter: source.adapter, actor }, { isSensitivePath, pathInScope });
  if (v.error) return json({ error: v.error, ...(v.detail !== undefined && { detail: v.detail }) }, v.status);
  if (!hasGrant(actor, 'schedule')) return grantRefusal('schedule');
  // Judged again from the file when it goes out; somebody kept to some parts of pages hears it now.
  if (v.limited && v.adapter.id === 'react' && namesAddress(v.cleanEdits)) return sectionRefused(SECTION_REFUSALS.otherFile, v.file);
  const bad = typedEditProblems(v.cleanEdits, { safeUrl, checkFragment });
  if (bad.length) return json({ error: 'a scheduled edit is not one the file can take', skipped: bad }, 422);
  const when = Date.parse(at);
  if (!when || when < Date.now() - 60000 || when > Date.now() + 366 * 24 * 3600 * 1000) return json({ error: 'bad time' }, 400);
  const id = crypto.randomUUID().replaceAll('-', '');
  const { home, names } = await shelf(env, repo);
  const no = await scheduleRefused(env, repo, home, names);
  if (no) return no;
  const author = await schedAuthor(request, env, repo, actor);
  if (!author) return json({ error: WHO_IS_IT, code: 'try_again' }, 503);
  const edits = v.cleanEdits.map(({ was, ...e }) => e);
  await putSchedule(env, `sched:${id}`,
    { repo: home, kind: 'source', adapter: v.adapter.id, path: v.file, branch, edits, message: `Scheduled publish: ${v.file} (via Kiln)`,
      at: when, desc: typeof desc === 'string' && desc.trim() ? desc.trim().slice(0, 200) : v.file, ...author },
    { expirationTtl: Math.ceil((when - Date.now()) / 1000) + 14 * 24 * 3600 });
  await noteCronWork(env, when);
  return json({ ok: true, id, at: when });
}

async function scheduleList(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'forbidden' }, 403);
  const mine = new Set([repo, ...(await shelf(env, repo)).names]);
  const out = [];
  for (const s of (await schedulesNoted(env)).all) {
    if (!mine.has(s.repo)) continue;
    const v = await scheduleOf(env, s);
    if (v) out.push({ id: s.name.slice(6), at: v.at, desc: v.desc, path: v.path, by: v.by, kind: v.kind === 'source' ? 'source' : 'page' });
  }
  return json({ schedules: out.sort((a, b) => a.at - b.at) });
}

async function scheduleCancel(request, env) {
  const { repo, id } = await request.json().catch(() => ({}));
  const actor = await authActor(request, env, repo);
  if (!actor || !/^[a-f0-9]{32}$/.test(id || '')) return json({ error: 'forbidden' }, 403);
  const v = await env.KILN.get(`sched:${id}`, 'json');
  if (!v || (v.repo !== repo && !(await shelf(env, repo)).names.includes(v.repo))) return json({ error: 'not found' }, 404);
  // Whoever may schedule a change to that page may take one back, and nobody else but an owner.
  if (!actor.admin) {
    if (actor.mode === 'suggest' || actor.mode === 'review') return json({ error: 'You can suggest changes here, not cancel a scheduled publish. Ask a site owner to cancel it.' }, 403);
    if (!hasGrant(actor, 'schedule')) return grantRefusal('schedule');
    if (!pathInScope(v.path, actor.paths)) return json({ error: 'outside your editing scope' }, 403);
  }
  await env.KILN.delete(`sched:${id}`);
  return json({ ok: true });
}

/**
 * The name to reach a repository by when the worker publishes on its own: the
 * one GitHub has for it now, so a publish scheduled before a rename lands in
 * the renamed repository without leaning on a redirect. null when the stored
 * name has become a different repository: that one is never published to.
 * A name the worker has no id on record for is used as it is, as before.
 * (The rule itself is whoAnswers.)
 */
async function publishName(env, repo) {
  const { id, seen, other } = await whoAnswers(env, repo);
  if (id === null || !seen) return repo;   // GitHub cannot be asked: the publish below waits for the next run by itself
  return other ? null : seen.name;
}

/** Publish the scheduled changes that are due. Answers the earliest time a schedule still stored wants (one due now: now; null: none), for cron:next. */
async function runDueSchedules(env) {
  // Repositories whose things are moving to a new name. A scheduled publish
  // that still names the old one is filed under the new one HERE, in the only
  // place that also publishes and deletes schedules: one pass reads each
  // schedule once, so it can be moved and published, never published twice.
  const moving = await movesUnderWay(env);
  const began = Date.now();
  // For cron:next (see "The five-minute run, kept light"): the earliest time a
  // schedule still stored wants, the ones due in this pass, and those it removed.
  let next = null;
  const want = (at) => { next = next === null ? at : Math.min(next, at); };
  const due = new Map();
  const gone = new Set();
  const drop = async (name) => { await env.KILN.delete(name); gone.add(name); };
  // Every schedule by its note; only those that are due, or have to be filed under a new name, are read.
  const { all, missed } = await schedulesNoted(env);
  const ready = [];
  for (const s of all) {
    const move = moving.get(s.repo);
    if (move) {
      const v = await scheduleOf(env, s);
      if (!v) continue;
      Object.assign(s, { v: { ...v, repo: move.to }, repo: move.to });
      const keep = keepExpiry(s.key);
      if (keep !== null) await putSchedule(env, s.name, s.v, keep);
    }
    if (s.at > Date.now()) { want(s.at); continue; }
    due.set(s.name, s.at);
    ready.push(s);
  }
  // One of each site in turn, and so many in a run: no site's schedules can keep another's from going out.
  const ended = new Map();
  let did = 0;
  // How often a schedule was begun and the run never got past it: a page can be made that no run survives, and
  // the same one came first again five minutes later, with everybody else's behind it.
  const begunKey = (k) => `schedbegun:${k.name}`;
  for (const s of inTurns(ready)) {
    const k = s.key;
    // A Cloud site whose plan has ended publishes nothing, as it edits
    // nothing. The schedule is held, not deleted: renewed within its 14-day
    // expiry, it goes out on the next run; otherwise it expires on its own.
    if (!ended.has(s.repo)) {
      if (ended.size >= SITES_A_RUN) { want(Date.now()); continue; }
      ended.set(s.repo, await repoPlanEnded(env, s.repo));
    }
    if (ended.get(s.repo)) { console.log(`[kiln-cron] ${k.name} held: the site's plan has ended`); continue; }
    if (did >= SCHEDULES_A_RUN) { want(Date.now()); break; }
    did++;
    const v = await scheduleOf(env, s);
    if (!v) continue;
    // Scheduled by the owner of a site whose files Kiln keeps: it goes out,
    // in their name, for as long as that account's site row stands. When the
    // row is gone it never goes out, and when the database cannot be asked
    // it waits for the next run.
    if (v.kept) {
      // Held to what their /gh proxy writes, here as when it was made: a
      // schedule stored before that rule was asked at /schedule never goes out.
      if (!keptFileWriteAllowed(v.path)) { console.log(`[kiln-cron] ${k.name} not published: Kiln does not change that file for the owner of a site it keeps`); await drop(k.name); continue; }
      let stands = await keptStands(env, { repo: v.repo, account_id: v.kept });
      if (stands === false) {
        // Two accounts of one person made one since (joins.js): the site is on the one that stands now.
        try { const now = await liveAccount(env, v.kept); if (now && now !== v.kept) stands = await keptStands(env, { repo: v.repo, account_id: now }); }
        catch { stands = null; }
      }
      if (stands === null) continue;
      if (!stands && await env.KILN.get(`carry:${v.repo}`)) { want(Date.now()); continue; }   // its site is moving to its owner's repository this minute, and takes it along
      if (!stands) { console.log(`[kiln-cron] ${k.name} not published: the site it was scheduled for is no longer on Kiln`); await drop(k.name); continue; }
    }
    // Whatever answers to the stored name now must be the repository the
    // schedule was made for. If the name has changed hands, the schedule
    // waits where it is: for its site to say where the repository went, or
    // for its expiry.
    let target;
    try { target = await publishName(env, v.repo); } catch { continue; }
    if (!target) { console.log(`[kiln-cron] ${k.name} not published: its repository's name now answers as another repository`); continue; }
    // Scheduled by somebody signed in with GitHub: only while they may still change the repository. One who was
    // taken off it since does not publish by what they left waiting. When GitHub cannot say, it waits for the next run.
    if (v.gh) {
      let may = null;
      try { const h = await installationHeaders(env, target); may = h && await stillMayPush(h, target, v.gh); } catch { /* the next run asks again */ }
      if (may === false) { console.log(`[kiln-cron] ${k.name} not published: whoever scheduled it may no longer change the repository`); await drop(k.name); continue; }
      if (!may) continue;
    }
    // Re-validate scope at fire time. A non-admin editor's access may have been
    // narrowed or their scope changed since they scheduled this (peopleUpsert
    // purges live sessions but leaves schedules); enforce the CURRENT scope so a
    // revoked path can't still publish. `admin === false` is stored explicitly;
    // legacy records without the field are left alone (can't retro-check).
    let sectionKeys = null;   // the author's CURRENT section limit, if any
    if (v.admin === false) {
      const people = await getPeople(env, v.repo);
      const p = people.find(x => x.email === v.byEmail && x.role === 'editor');
      if (p && hasSectionLimit(p.keys)) sectionKeys = p.keys;
      const kindOk = v.kind === 'source' ? !!getAdapter(v.adapter)?.canEdit(v.path) : isHtmlPath(v.path);
      // Made suggest-only or comment-only, or no longer allowed to schedule,
      // since this was set: it does not go out.
      const mayStillPublish = p && p.mode !== 'suggest' && p.mode !== 'review' && hasGrant(p, 'schedule');
      const kept = v.kind === 'source' ? sourcePathSensitive(v.path, isSensitivePath) : isSensitivePath(v.path);
      // Limited to some parts of pages since: a content file holds none of them (refuseSourcePath in source.js).
      if (!p || !mayStillPublish || kept || !pathInScope(v.path, p.paths) || !kindOk || (sectionKeys && v.kind === 'source')) {
        await drop(k.name);
        continue;
      }
    }
    // Content files: the same checks and the same commit as /source/commit.
    if (v.kind === 'source') {
      try {
        const h = await installationHeaders(env, target);
        if (!h) continue;
        const vs = validateSourceRequest({ file: v.path, edits: v.edits, adapter: v.adapter, actor: { name: v.by, admin: v.admin !== false, keys: sectionKeys || [] } }, { isSensitivePath, pathInScope });
        if (vs.error) { console.log(`[kiln-cron] ${k.name} not published: ${vs.error}`); await publishNotTaken(env, target, 'scheduled'); await drop(k.name); continue; }
        const r = await commitSourceEdits(h, target, v.branch, vs, { message: v.message, author: `${v.by} (via Kiln, scheduled)`, email: schedEmail(v) });
        if (r.status === 200 || r.status === 422 || r.status === 404) await drop(k.name);
        if (r.status === 200 && !r.body.unchanged && !KILN_BRANCH_RE.test(String(v.branch))) await notePublish(env, target, { by: v.admin === false ? 'editor' : 'person', scheduled: true });
        if (r.status === 422 || r.status === 404) await publishNotTaken(env, target, 'scheduled');   // given up: it cannot be applied (problems.js)
        if (r.status !== 200) console.log(`[kiln-cron] ${k.name}: ${r.body.error}`);
      } catch (err) {
        console.error('[kiln-cron]', k.name, err);
      }
      continue;
    }
    let begunNow = false;
    try {
      const itok = await installationToken(env, target);
      if (!itok) continue;
      const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };
      const cur = await fetch(`${GH}/repos/${target}/contents/${encodeURIComponent(v.path)}?ref=${v.branch}`, { headers: h });
      const curJson = cur.ok ? await withContent(h, target, await cur.json()) : null;
      const sha = curJson ? curJson.sha : undefined;
      // Field-level edits: re-apply against the CURRENT source so anything
      // published in the meantime survives (same merge model as live editing).
      // A raw `content` snapshot is the legacy, lossy path.
      let content = v.content;
      if (v.edits) {
        if (!curJson) continue;   // page vanished — leave the schedule for the next tick
        const source = utf8FromB64(curJson.content);
        const begun = Number(await env.KILN.get(begunKey(k))) || 0;
        if (begun >= 2 || tangled(source)) { console.warn(`[kiln-cron] ${k.name} not published: its page cannot be read`); await publishNotTaken(env, target, 'scheduled'); await drop(k.name); await env.KILN.delete(begunKey(k)); continue; }
        await env.KILN.put(begunKey(k), String(begun + 1), { expirationTtl: 24 * 3600 });
        begunNow = true;
        const { html, applied } = applyEdits(source, v.edits);
        // The parts it was to change are gone from the page: there is nothing to publish, now or later.
        if (!applied.length) { console.log(`[kiln-cron] ${k.name} not published: its parts are no longer on the page`); await publishNotTaken(env, target, 'scheduled'); await drop(k.name); continue; }
        content = b64FromUtf8(html);
      }
      // The content guard, on the whole page as it would go out: each part was
      // checked when this was scheduled, and parts can add up to more.
      if (v.admin === false) {
        const bad = checkDocumentWrite(curJson ? utf8FromB64(curJson.content) : null, utf8FromB64(content));
        if (bad) { console.log(`[kiln-cron] ${k.name} not published: it would add ${bad.split(':')[0]} to the page`); await publishNotTaken(env, target, 'scheduled'); await drop(k.name); continue; }
      }
      // Section scope, held again now: the page as it would go out changes
      // only the parts the author may edit today. Otherwise it never goes out.
      if (sectionKeys && !KILN_BRANCH_RE.test(String(v.branch))) {
        const r = sectionWriteRefusal({ keys: sectionKeys }, v.path, { isNew: !curJson, oldB64: curJson?.content, newB64: content });
        if (r) { console.log(`[kiln-cron] ${k.name} not published: ${r.error}`); await drop(k.name); continue; }
      }
      const res = await fetch(`${GH}/repos/${target}/contents/${encodeURIComponent(v.path)}`, {
        method: 'PUT', headers: h,
        body: JSON.stringify({ message: v.message, content, branch: v.branch, sha,
          author: { name: `${v.by} (via Kiln, scheduled)`, email: schedEmail(v) } }),
      });
      if (res.ok || res.status === 409) await drop(k.name);
      if (res.status === 409) await publishNotTaken(env, target, 'scheduled');   // given up (problems.js)
      if (res.ok && !KILN_BRANCH_RE.test(String(v.branch))) await notePublish(env, target, { by: v.admin === false ? 'editor' : 'person', scheduled: true });
    } catch (err) {
      console.error('[kiln-cron]', k.name, err);
    } finally {
      // The run got past it, whatever came of it. The store may refuse a second write to one key within a second: then once more.
      if (begunNow) await env.KILN.delete(begunKey(k)).catch(() => new Promise(r => setTimeout(r, 1100)).then(() => env.KILN.delete(begunKey(k)))).catch(() => {});
    }
  }
  // A due schedule still stored (held, or GitHub could not be reached) is
  // looked at again next run for an hour after it was due; after that, hourly.
  for (const [name, at] of due) if (!gone.has(name) && Date.now() - at < CRON_HELD_RETRY_MS) want(Date.now());
  // A move under way is looked at every run until it is done, whatever the moves' own listing shows
  // later in this run (this pass rewrites a move's record, and a listing can be behind a write).
  if (moving.size) want(Date.now());
  // Every schedule the listing showed has been read once: none names an old
  // name any more. A move that began too shortly before this pass may have a
  // schedule the listing did not show yet (MOVE_LIST_LAG_MS): a later pass
  // marks it.
  for (const [id, to] of missed ? [] : new Map([...moving.values()].map(m => [m.id, m.to]))) {
    const mv = await env.KILN.get(`rmove:${id}`, 'json');
    if (mv && mv.to === to && !(mv.done && mv.done.sched) && began - (Number(mv.at) || 0) > MOVE_LIST_LAG_MS) {
      await env.KILN.put(`rmove:${id}`, JSON.stringify({ ...mv, done: { ...(mv.done || {}), sched: true } }));
    }
  }
  return next;
}

// ─── Presence (who else is editing this page right now) ─────────────────────
// pres:<repo>:<path>:<name> → { name, role, ts }   (TTL 90s; client pings every 30s)
//
// Filed under the name the site asks with and gone within minutes, so it is
// the one thing that does not follow a renamed repository: for a few minutes
// after the config changes, people on pages loaded before and after it do not
// see each other.
//
// Advisory only: Kiln merges concurrent edits per-field at publish time (see
// editFile's sha-conflict retry), so presence exists to make humans AWARE of
// each other — the editor shows "Susan is also editing this page" and gates
// same-field overwrites behind a confirm at publish.

/** requirePush with a short KV cache — presence pings every 30s, and burning a
 *  GitHub API call per ping per admin adds up. Cache hits only apply here, never
 *  to the people/schedule admin routes. */
async function requirePushCached(request, env, repo) {
  if (!repo) return false;
  // askingToken holds an owner session to its own repository before the
  // cache is asked: two sessions can carry the same token (adopted twice).
  const asking = await askingToken(request, env, repo);
  if (!asking) return false;
  if (asking.kept) return requirePush(request, repo, env);   // a kept owner: GitHub is not asked, so there is no answer of its to remember
  const auth = asking.token;
  const digest = bufToB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${auth}:${repo}`)));
  const cacheKey = `pauth:${digest}`;
  if (await env.KILN.get(cacheKey)) return true;
  if (!(await requirePush(request, repo, env))) return false;
  await env.KILN.put(cacheKey, '1', { expirationTtl: 300 });
  return true;
}

// A presence entry is rewritten at most this often while nothing changes, and
// lives a little longer than that, so a person stays listed between writes.
// The cost: someone who closes the editor is shown for up to six and a half
// minutes, not ninety seconds.
const PRESENCE_REWRITE_MS = 5 * 60 * 1000;
const PRESENCE_TTL_S = 390;

// Where KV is kept light (a copy someone runs themselves, kvKeptLight), who has
// an entry is listed at most once every two minutes by this copy of the worker,
// and remembered here in between (not in KV: keeping it there would cost a
// write a minute). Between listings the entries already known are read again,
// so a person who leaves or moves page shows at once; a person who arrives
// through this copy is added at once, and one who arrives through another copy
// shows within about three minutes. The editor pings every 30 seconds while its
// tab is in view, and a listing on every ping spends a free Cloudflare account's
// 1,000 daily listings in about eight hours of one open editor. Kiln Cloud lists
// on every ping, as before. Plain values only, never a promise, so no request
// waits on another's work.
const PRESENCE_LIST_MS = 2 * 60 * 1000;
const presenceNames = new WeakMap();   // the KV namespace -> Map(repo -> { at, names: Set of keys })
async function presenceKeys(env, repo, now, { add = null, drop = null } = {}) {
  if (!kvKeptLight(env)) {
    if (drop) return [];
    return (await env.KILN.list({ prefix: `pres:${repo}:` })).keys.map(k => k.name);
  }
  let byRepo = presenceNames.get(env.KILN);
  if (!byRepo) { byRepo = new Map(); presenceNames.set(env.KILN, byRepo); }
  let seen = byRepo.get(repo);
  if (!drop && (!seen || now - seen.at >= PRESENCE_LIST_MS || now < seen.at)) {
    const list = await env.KILN.list({ prefix: `pres:${repo}:` });
    seen = { at: now, names: new Set(list.keys.map(k => k.name)) };
    byRepo.delete(repo);
    byRepo.set(repo, seen);
    if (byRepo.size > 500) byRepo.delete(byRepo.keys().next().value);
  }
  if (!seen) return [];
  if (add) seen.names.add(add);
  if (drop) seen.names.delete(drop);
  return [...seen.names];
}

/**
 * Which editor build a site runs (KLR-18): the build a signed-in editor says it
 * is, kept per repository as `ebuild:<repo>` { build, at }. Written when the
 * build changes, and otherwise at most once a day, so a day of editing costs
 * one write. The operator's overview shows it beside each site.
 *
 * While EDITOR_DAYS is on, the same moment also says that the site's editor
 * was opened today (editor-days.js): the site and the day, never who opened
 * it or what they did. The record then holds `day`, the last day that was
 * written, so the database is asked once a day for a site and never read
 * here. A day that could not be written is tried again at the next ping.
 */
const EDITOR_BUILD_REFRESH_MS = 24 * 3600 * 1000;
async function noteEditorBuild(env, repo, build, now = Date.now()) {
  if (typeof build !== 'string' || !/^[\w.-]{1,40}$/.test(build)) return;
  let had = null;
  try { had = await env.KILN.get(`ebuild:${repo}`, 'json'); } catch { /* treat as absent */ }
  const day = await noteEditorDay(env, repo, { now, had: had?.day });   // null while EDITOR_DAYS is off, and when the day could not be kept
  if (had && had.build === build && now - (had.at || 0) < EDITOR_BUILD_REFRESH_MS && (!day || day === had.day)) return;
  try { await env.KILN.put(`ebuild:${repo}`, JSON.stringify({ build, at: now, ...(day ? { day } : {}) })); } catch { /* the ping still answers */ }
}

async function presencePing(request, env) {
  const { repo, path: pagePath, name, build, leave } = await request.json().catch(() => ({}));
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || typeof pagePath !== 'string' || !pagePath.startsWith('/')) {
    return json({ error: 'bad request' }, 400);
  }
  // Editor session, or admin token (cached push check).
  let who = null, role = null, scope = null;
  const sess = request.headers.get('X-Kiln-Session');
  if (sess && /^[a-f0-9]{64}$/.test(sess)) {
    const e = await editorSession(env, sess);
    if (e && (!e.exp || e.exp >= Date.now()) && e.role === 'editor' && (e.repo === repo || await sameOnRecord(env, e.repo, repo)) && !(await answersAsAnother(env, repo, e.rid))) {
      who = e.name; role = 'editor';
      scope = { paths: e.paths || [''], keys: e.keys || [], features: e.features || null, mode: e.mode || null };  // editor UI uses this to gate handles + menu + suggest-mode publish
    }
  }
  if (!who && (await requirePushCached(request, env, repo))) {
    who = String(name || 'Owner').slice(0, 64);
    role = 'owner';
  }
  if (!who) return json({ error: 'forbidden' }, 403);

  // Colons delimit the KV key, so strip them from the (partly client-supplied)
  // name before composing pres:<repo>:<name> — otherwise a crafted value could
  // shadow another user's presence key. The trusted `role` is server-derived
  // above, so display-name spoofing is the whole ceiling here.
  const safe = (s, n) => String(s).replaceAll(':', ' ').slice(0, n);
  const nameKey = safe(who, 64);
  // ONE presence entry per person (keyed by name, not name+page): each ping
  // overwrites the last, so the entry follows them as they navigate instead of
  // leaving a stale "editing /about" row behind for every page they visited.
  const myKey = `pres:${repo}:${nameKey}`;
  // Signing out says so (`leave: true`): the entry is removed, so the person
  // stops counting as online at once and not when the entry runs out. It is
  // the entry under the name this sign-in answers to, nobody else's. A removal
  // that fails is not an error to the person signing out: the entry runs out.
  if (leave === true) {
    let left = true;
    try { await env.KILN.delete(myKey); } catch { left = false; }
    if (left) await presenceKeys(env, repo, Date.now(), { drop: myKey });
    return json({ ok: true, left });
  }
  // The editor pings every 30 seconds. Writing each ping would spend a free
  // account's whole day of KV writes (1,000) in one person's working day, and
  // then nobody can sign in. So the entry is written when the person arrives
  // or moves to another page, and otherwise once every five minutes.
  const page = String(pagePath).slice(0, 200);
  const now = Date.now();
  let mine = null;
  try { mine = await env.KILN.get(myKey, 'json'); } catch { /* treat as absent */ }
  if (!(mine && mine.page === page && mine.role === role && now - (mine.ts || 0) < PRESENCE_REWRITE_MS)) {
    await env.KILN.put(myKey, JSON.stringify({ name: nameKey, role, page, ts: now }), { expirationTtl: PRESENCE_TTL_S });
  }
  await noteEditorBuild(env, repo, build, now);

  // `others` = people on THIS page; `online` = everyone editing the site right
  // now. Dedupe by name (keep the freshest) so entries written under the old
  // per-page key format can't produce duplicate rows while they age out.
  const byName = new Map();
  for (const name of await presenceKeys(env, repo, now, { add: myKey })) {
    if (name === myKey) continue;
    const v = await env.KILN.get(name, 'json');
    if (!v || v.name === nameKey) continue;
    if (now - (v.ts || 0) > PRESENCE_TTL_S * 1000) continue;   // left; the entry has not expired yet
    const prev = byName.get(v.name);
    if (!prev || (v.ts || 0) > (prev.ts || 0)) byName.set(v.name, v);
  }
  const online = [...byName.values()].map(v => ({ name: v.name, role: v.role, page: v.page || '' }));
  const others = online.filter(v => v.page === String(pagePath)).map(({ name, role }) => ({ name, role }));
  return json({ ok: true, others, online, scope });
}

// ─── Comments (review threads pinned to pages) ──────────────────────────────
// cmt:<repo>:<encodeURIComponent(page)>:<threadId> → thread record. Comments are
// plain-text DATA returned as JSON — never written into site HTML, so the
// sanitizers don't apply; escaping at render time is the editor UI's job.
// Author identity always comes from the auth actor, never the body (no spoofing).
// No TTL: threads persist until an admin deletes them. Read-modify-write on
// replies is last-write-wins (same as people/presence) — acceptable for review
// chatter, not a ledger.

/** Page paths are opaque strings: trim, drop leading slashes, cap at 300 chars,
 *  refuse empty / `..`. Returns the normalized page or null. */
function normalizePagePath(path) {
  if (typeof path !== 'string') return null;
  const p = path.trim().replace(/^\/+/, '');
  if (!p || p.length > 300 || p.includes('..')) return null;
  return p;
}

/** KV key for one thread. The page is URI-encoded so a page containing `:` (or
 *  anything else) can't forge the key's delimiters — repo is [\w.-/] only, so
 *  splitting on `:` stays unambiguous. */
function commentKey(repo, page, id) {
  return `cmt:${repo}:${encodeURIComponent(page)}:${id}`;
}

/**
 * A page got another address: POST /page/moved { repo, branch, from, to, part, skip }, the owner only. What people left
 * on it goes along, a part at a time (page-moved.js), once the page is at its new address in the repository. With
 * `ask`, nothing is done: the answer says that this service can.
 */
async function pageMoved(request, env) {
  const { repo, branch = 'main', from: was, to: now, part = 'people', skip = 0, ask, gone } = await request.json().catch(() => ({}));
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  if (ask) return json({ ok: true });
  const from = normalizePagePath(was), to = normalizePagePath(now);
  // The page was deleted: comments on it wait for nobody any more (the dashboard's card, the email).
  if (gone === true) {
    if (!from || !isHtmlPath(from)) return json({ error: 'bad path' }, 400);
    await waitingMoved(env, { names: [repo, ...(await shelf(env, repo)).names], from });
    return json({ ok: true });
  }
  if (!from || !to || from === to || ![from, to].every(p => isHtmlPath(p) && !isSensitivePath(p))) return json({ error: 'bad path' }, 400);
  if (typeof branch !== 'string' || branch.includes('..') || !/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  if (!['people', 'comments', 'suggestions', 'schedules'].includes(part) || !Number.isInteger(skip) || skip < 0) return json({ error: 'bad part' }, 400);
  if (part === 'people') {
    const itok = await installationToken(env, repo);
    if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
    const r = await fetch(`${GH}/repos/${repo}/contents/${to.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    if (r.status === 404) return json({ error: 'the page is not at that address yet', code: 'not_there' }, 409);
    if (!r.ok) return json({ error: 'could not look at the site' }, 502);
  }
  return json({ ok: true, ...await carryAlong(env, { repo, from, to, part, skip }, { shelf, shelfEntries, shelfRead, commentKey, keepExpiry, pathInScope, withPeopleLock, getPeople, peopleHome, tokensOf, waitingMoved }) });
}

/** Validate a comment write. Returns { error } or the normalized { page, text, anchor }.
 *  `anchor` is an opaque client hint ({key?, sel?, x?, y?}) — stored as sent, but
 *  size-capped so a hostile client can't stuff arbitrary payloads into KV. */
function validateCommentInput({ path, text, anchor } = {}) {
  const page = normalizePagePath(path);
  if (!page) return { error: 'bad path' };
  if (typeof text !== 'string' || !text.trim()) return { error: 'missing text' };
  const t = text.trim();
  if (t.length > 4000) return { error: 'text too long' };
  let a = null;
  if (anchor !== undefined && anchor !== null) {
    if (typeof anchor !== 'object' || Array.isArray(anchor)) return { error: 'bad anchor' };
    let ser;
    try { ser = JSON.stringify(anchor); } catch { return { error: 'bad anchor' }; }
    if (typeof ser !== 'string' || ser.length > 600) return { error: 'bad anchor' };
    for (const k of ['key', 'sel'])
      if (anchor[k] !== undefined && (typeof anchor[k] !== 'string' || anchor[k].length > 200)) return { error: 'bad anchor' };
    for (const k of ['x', 'y'])
      if (anchor[k] !== undefined && !(typeof anchor[k] === 'number' && Number.isFinite(anchor[k]) && anchor[k] >= 0 && anchor[k] <= 100)) return { error: 'bad anchor' };
    a = anchor;
  }
  return { page, text: t, anchor: a };
}

/**
 * Comments follow the same path grants as editing: an editor (a comment-only
 * reviewer included) reads and writes threads only on pages inside the paths
 * they were given. The owner sees every page.
 */
/** Writing comments takes the Comments grant; a review seat is comment-only by definition. */
function canComment(actor) {
  return actor.mode === 'review' || hasGrant(actor, 'comments');
}
function commentInScope(actor, page) {
  return !!actor.admin || pathInScope(page, actor.paths);
}

async function commentList(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  const page = normalizePagePath(url.searchParams.get('path') || '');
  if (!page) return json({ error: 'bad path' }, 400);
  if (!commentInScope(actor, page)) return json({ error: 'outside your editing scope' }, 403);
  const { names } = await shelf(env, repo);
  const { entries, truncated } = waitingFirst((await shelfEntries(env, names, name => commentKey(name, page, ''), Infinity)).entries, THREADS_READ);
  const threads = [];
  for (let i = 0; i < entries.length; i += 25) {
    for (const v of await Promise.all(entries.slice(i, i + 25).map(e => shelfRead(env, e)))) if (v) threads.push(v);
  }
  threads.sort((a, b) => (b.created || 0) - (a.created || 0));
  return json(truncated ? { threads, truncated: true } : { threads });
}

/** A thread that is resolved says so beside its key too: a list can then read those that wait first. */
const threadMark = (t) => (t.status === 'open' ? {} : { metadata: { decided: true } });
const THREADS_READ = 900;      // a request may read about a thousand entries
/** The entries to read, those that wait first; `rest` is how many are left out. */
function waitingFirst(entries, most) {
  const inOrder = [...entries.filter(e => !e.decided), ...entries.filter(e => e.decided)];
  return { entries: inOrder.slice(0, most), truncated: inOrder.length > most };
}

async function commentCounts(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // Null-prototype map: a page literally named "__proto__" must stay plain data.
  const counts = Object.create(null);
  let total = 0;
  // The badge asks on every page load and reads up to a thousand threads, so
  // this is the one reader that leaves an unfinished move to the others.
  const { names } = await shelf(env, repo, { step: false });
  const waiting = (await shelfEntries(env, names, name => `cmt:${name}:`, Infinity)).entries.filter(e => !e.decided);
  const { entries, truncated } = waitingFirst(waiting, THREADS_READ);
  for (let i = 0; i < entries.length; i += 25) {
    for (const v of await Promise.all(entries.slice(i, i + 25).map(e => shelfRead(env, e)))) {
      if (!v || v.status !== 'open') continue;
      // Out-of-scope pages are left out entirely — not even their names.
      if (!commentInScope(actor, v.page)) continue;
      counts[v.page] = (counts[v.page] || 0) + 1;
      total++;
    }
  }
  return json(truncated ? { counts, total, truncated: true } : { counts, total });
}

async function commentPost(request, env) {
  const { repo, path, thread, text, anchor, at } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // Anchors belong to new threads only; on a reply the field is ignored.
  const v = validateCommentInput({ path, text, anchor: thread == null ? anchor : undefined });
  if (v.error) return json({ error: v.error }, 400);
  if (!commentInScope(actor, v.page)) return json({ error: 'outside your editing scope' }, 403);
  if (!canComment(actor)) return grantRefusal('comments');
  const msg = { by: actor.name, email: actor.email, ts: Date.now(), text: v.text };
  // New threads are filed under the name the repository's things are under; a
  // thread that has not yet moved there after a rename is found where it is.
  const { names } = await shelf(env, repo);
  if (thread != null) {
    if (!/^[a-f0-9]{12}$/.test(String(thread))) return json({ error: 'bad thread' }, 400);
    const found = await shelfFind(env, names, name => commentKey(name, v.page, thread));
    if (!found) return json({ error: 'not found' }, 404);
    const t = found.value;
    if ((t.messages || []).length >= 200) return json({ error: 'thread full' }, 413);
    t.messages = [...(t.messages || []), msg];
    // Replying to a resolved thread does NOT reopen it — reopening is explicit.
    await found.save(t, threadMark(t));
    if (t.status === 'open') await waitsForOwner(env, { names: [repo, ...names], item: commentItem(v.page, thread), at: msg.ts, actor });
    return json({ thread: t });
  }
  const id = [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
  // `at`: the page's address, which its file name does not always tell: the owner's email leads there (waiting-notices.js).
  const t = { id, page: v.page, ...(ownPath(at) && { at }), status: 'open', anchor: v.anchor, created: Date.now(), resolved: null, messages: [msg] };
  await env.KILN.put(commentKey(names[0], v.page, id), JSON.stringify(t));
  await waitsForOwner(env, { names: [repo, ...names], item: commentItem(v.page, id), at: msg.ts, actor });
  return json({ thread: t });
}

async function commentResolve(request, env) {
  const { repo, path, thread, resolved } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  const page = normalizePagePath(path);
  if (!page || !/^[a-f0-9]{12}$/.test(String(thread || '')) || typeof resolved !== 'boolean') {
    return json({ error: 'bad request' }, 400);
  }
  if (!canComment(actor)) return grantRefusal('comments');
  if (!commentInScope(actor, page)) return json({ error: 'outside your editing scope' }, 403);
  const { names } = await shelf(env, repo);
  const found = await shelfFind(env, names, name => commentKey(name, page, thread));
  if (!found) return json({ error: 'not found' }, 404);
  const t = found.value;
  t.status = resolved ? 'resolved' : 'open';
  t.resolved = resolved ? { by: actor.name, ts: Date.now() } : null;
  await found.save(t, threadMark(t));
  if (resolved) await waitingDone(env, { names: [repo, ...names], item: commentItem(page, thread) });
  return json({ thread: t });
}

async function commentDelete(request, env) {
  const { repo, path, thread } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // Deletion is destructive and unscoped — owner only; editors (incl. reviewers) get 403.
  if (!actor.admin) return json({ error: 'admin only' }, 403);
  const page = normalizePagePath(path);
  if (!page || !/^[a-f0-9]{12}$/.test(String(thread || ''))) return json({ error: 'bad request' }, 400);
  // Under every name it may be filed under, or an unfinished move would bring it back.
  const { names } = await shelf(env, repo);
  for (const name of names) await env.KILN.delete(commentKey(name, page, thread));
  await waitingDone(env, { names: [repo, ...names], item: commentItem(page, thread) });
  return json({ ok: true });
}

// ─── Suggestions (suggest-mode publishing: propose → review → merge) ────────
// sug:<repo>:<12hex> → suggestion record (see the KV block above). A suggestion
// is a DEFERRED editor write: the same field-level {key,html}|{key,attr,value}
// edits a live publish sends, held in KV until an admin decides. Approval runs
// the identical server-side merge as PATCH /api/v1/edits — re-apply by key
// against the CURRENT page, content-guard, PUT with the fresh sha — so interim
// publishes to other fields survive and nothing executable can ride in. Edits
// are validated at submission time (shape, fragment guard, section keys) AND
// content-guarded again at approval; the suggester keeps commit authorship
// while the decide record keeps the approver. No TTL: the trail persists.

/** Validate a suggestion submission against the SESSION's section keys.
 *  Returns { error, status, detail? } to reject, or the normalized
 *  { page, edits, note, branch, baseSha }. Per-edit rules are validateApiEdits'
 *  — a suggestion inherits exactly the checks a live API write gets. */
function validateSuggestionInput({ path, edits, note, branch, baseSha } = {}, keys, judge) {
  const page = normalizePagePath(path);
  if (!page) return { error: 'bad path', status: 400 };
  const invalid = validateApiEdits(edits, keys, judge);
  if (invalid) return { error: invalid.error, status: invalid.status, ...(invalid.detail !== undefined && { detail: invalid.detail }) };
  let n = '';
  if (note !== undefined && note !== null) {
    if (typeof note !== 'string' || note.length > 500) return { error: 'bad note', status: 400 };
    n = note.trim();
  }
  // The optional preview branch must be a kiln scratch branch (the only heads a
  // suggest-mode session may create — see suggestWriteViolation); it is stored
  // for the admin's "Open preview" link, never dereferenced server-side.
  let b = null;
  if (branch !== undefined && branch !== null && branch !== '') {
    if (typeof branch !== 'string' || branch.includes('..') || !/^kiln[/-][\w./-]{1,80}$/.test(branch)) {
      return { error: 'bad branch', status: 400 };
    }
    b = branch;
  }
  let base = null;
  if (baseSha !== undefined && baseSha !== null && baseSha !== '') {
    if (!/^[a-f0-9]{40}$/.test(String(baseSha))) return { error: 'bad baseSha', status: 400 };
    base = baseSha;
  }
  return { page, edits, note: n, branch: b, baseSha: base };
}

/**
 * A page's text as it is on the live branch now, or null when it cannot be
 * read. For what a suggestion remembers of the words it replaces: worth one
 * look, never worth refusing the suggestion.
 */
async function pageNow(env, repo, page, branch = null) {
  try {
    const itok = await installationToken(env, repo);
    if (!itok) return null;
    const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
    const res = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(page)}${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`, { headers: h });
    return res.ok ? utf8FromB64((await withContent(h, repo, await res.json())).content) : null;
  } catch { return null; }
}

/** How one edit's HTML is judged against what its part holds on the page now (`source`, null when it could not be read). */
function overWhatStands(source) {
  let fields;   // the page is read once, however many edits there are
  return (e) => {
    const held = typeof source === 'string' && typeof e.key === 'string' ? wordsUnder(source, [{ key: e.key }], fields ||= indexHtml(source).fields)[0] : null;
    return typeof held === 'string' ? checkFragmentOver(held, e.html) : checkFragment(String(e.html));
  };
}

async function suggestionCreate(request, env) {
  const { repo, path, edits, note, branch, baseSha } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // An admin's suggestion would have no reviewer above them — they publish directly.
  if (actor.admin) return json({ error: 'admins publish directly' }, 400);
  if (actor.mode === 'review') return json({ error: 'review-mode: comment-only access' }, 403);
  let v = validateSuggestionInput({ path, edits, note, branch, baseSha }, actor.keys);
  const page = v.status === 422 ? normalizePagePath(path) : null;
  if (page && isHtmlPath(page) && !isSensitivePath(page) && pathInScope(page, actor.paths)) {   // a part of the site's own may hold a film or a form
    v = validateSuggestionInput({ path, edits, note, branch, baseSha }, actor.keys, overWhatStands(await pageNow(env, repo, page)));
  }
  if (v.status) return json({ error: v.error, ...(v.detail !== undefined && { detail: v.detail }) }, v.status);
  // Same write scope as a live publish: the session's path grants + the
  // sensitive denylist. A suggestion an admin approves must never reach a page
  // the suggester couldn't have touched themselves.
  if (isSensitivePath(v.page) || !pathInScope(v.page, actor.paths)) {
    return json({ error: 'outside your editing scope' }, 403);
  }
  // Suggestions are field edits to an HTML page; approval guards them as HTML.
  if (!isHtmlPath(v.page)) return json({ error: 'suggestions are for HTML pages' }, 400);
  const id = randomHex(6);
  const sug = {
    id, page: v.page, by: actor.name, email: actor.email, ts: Date.now(), note: v.note,
    edits: rememberWords(await pageNow(env, repo, v.page), v.edits), branch: v.branch, baseSha: v.baseSha, status: 'open', decided: null, commit: null,
  };
  const { names, home } = await shelf(env, repo);
  await env.KILN.put(`sug:${home}:${id}`, JSON.stringify(sug));
  await waitsForOwner(env, { names: [repo, ...names], item: suggestionItem(id), at: sug.ts, actor });
  return json({ suggestion: sug });
}

// ─── An assistant suggests ───────────────────────────────────────────────────
// PATCH /api/v1/edits with a token whose kind is `suggest` (see "API tokens"):
// the call has passed every check a publish passes, and in place of the commit
// a suggestion is stored, in the queue the invited people's suggestions are in.
// It says it is an assistant's wherever a name is shown, since the name itself
// says so, in every editor ever built; and it has no address, since a token is
// nobody. `assistant.id` is the token's, for the limit below.
//
// How many of one token's suggestions may wait. An owner who does not look for
// a month should not come back to a thousand. KV lists can be a minute behind,
// so calls sent all at once can go a little over.
const ASSISTANT_WAITING_MAX = 30;
// All that wait are read together for the owner's list, so one may not be huge:
// this is many times the words of a long page.
const ASSISTANT_SUGGESTION_MAX = 200_000;
// Decided ones go after a while (the commit stays in the site's history): a
// token that suggests every day would fill the owner's list for good, and that
// list is read whole.
const ASSISTANT_DECIDED_KEPT = 30 * 24 * 3600;

const editSaid = (e) => JSON.stringify([e.key, e.attr ?? null, e.attr !== undefined ? e.value : e.html]);

async function assistantSuggests(env, tok, { page, source, edits, applied, skipped, message }) {
  const { names, home } = await shelf(env, tok.repo);
  // Its suggestions are found by the first letters of their ids, so that
  // counting them does not read everybody else's.
  const mine = String(tok.id).slice(0, 4);
  const { entries } = await shelfEntries(env, names, name => `sug:${name}:${mine}`, Infinity);
  const wanted = rememberWords(source, edits.filter(e => applied.includes(e.key)));
  const same = wanted.map(editSaid).join();
  const answer = (id, waiting) => json({
    suggested: true, id, page, keys: [...new Set(wanted.map(e => e.key))], skipped, waiting,
    message: 'This is a suggestion. Nothing on the site has changed, and nothing will until the site’s owner approves it in the editor, under Suggestions.',
  }, 202);
  let waiting = 0, already = null;
  for (const entry of entries) {
    const s = await shelfRead(env, entry);
    if (!s || s.status !== 'open' || s.assistant?.id !== tok.id) continue;
    waiting++;
    // The same one again: an answer was lost on the way and the call was sent once more.
    if (s.page === page && s.edits.map(editSaid).join() === same) already = s.id;
  }
  if (already) return answer(already, waiting);
  if (waiting >= ASSISTANT_WAITING_MAX) {
    return json({ error: `${waiting} suggestions made with this token already wait for the site’s owner, and that is as many as may wait at once. Nothing was sent. There is room again once the owner has approved or declined some.`, code: 'too_many_waiting', waiting }, 409);
  }
  const taken = new Set(entries.map(e => e.key.slice(-12)));
  let id;
  do { id = mine + randomHex(4); } while (taken.has(id));
  const record = JSON.stringify({
    id, page, by: `${tok.name} (assistant)`, assistant: { id: tok.id, name: tok.name }, ts: Date.now(),
    note: typeof message === 'string' ? message.trim().slice(0, 500) : '',
    edits: wanted, branch: null, baseSha: null, status: 'open', decided: null, commit: null,
  });
  if (record.length > ASSISTANT_SUGGESTION_MAX) {
    return json({ error: `This is more than one suggestion may hold (${ASSISTANT_SUGGESTION_MAX / 1000} KB). Nothing was sent. Send fewer fields at a time.` }, 413);
  }
  await env.KILN.put(`sug:${home}:${id}`, record);
  await waitsForOwner(env, { names: [tok.repo, ...names], item: suggestionItem(id) });
  return answer(id, waiting + 1);
}

/**
 * Whether a suggestion is this invited person's own. It is told by the address
 * they signed in with. Two missing addresses are not a match: a suggestion kept
 * without an address is read only by a sign-in that has none either and that
 * carries the name the suggestion was sent under. So a suggester reads their
 * own suggestions, with what was decided, when, and the owner's note, and
 * never anybody else's.
 */
function suggestionIsOf(sug, actor) {
  if (!sug || !actor) return false;
  if (sug.assistant) return false;   // an API token's: the owner's to read, whatever name it carries
  if (sug.email || actor.email) return !!sug.email && sug.email === actor.email;
  return !!sug.by && sug.by === actor.name;
}

const SUGGESTIONS_READ = 900;      // a request may read about a thousand entries
const SUGGESTIONS_DECIDED = 300;

async function suggestionList(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  const { names } = await shelf(env, repo);
  const { entries } = await shelfEntries(env, names, name => `sug:${name}:`, Infinity);
  // One that waits is never left out for ones that are decided: those marked as
  // decided, or with an end of their own, are read last, and of the decided only
  // the newest are answered.
  const inOrder = [...entries.filter(e => !e.ends), ...entries.filter(e => e.ends)];
  let truncated = inOrder.length > SUGGESTIONS_READ, open = [], decided = [];
  const newest = (list) => list.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  for (let i = 0; i < Math.min(inOrder.length, SUGGESTIONS_READ); i += 25) {
    for (const v of await Promise.all(inOrder.slice(i, Math.min(i + 25, SUGGESTIONS_READ)).map(e => shelfRead(env, e)))) {
      // Editors see only their own submissions; admins review everything.
      if (!v || (!actor.admin && !suggestionIsOf(v, actor))) continue;
      (v.status === 'open' ? open : decided).push(v);
    }
    if (decided.length > SUGGESTIONS_DECIDED) { truncated = true; decided = newest(decided).slice(0, SUGGESTIONS_DECIDED); }
  }
  const suggestions = newest([...open, ...decided]);
  const counts = { open: open.length };
  return json(truncated ? { suggestions, counts, truncated: true } : { suggestions, counts });
}

// On a site Kiln hosts, a suggestion's branch has a preview of its own
// (hosted.js). Once the suggestion is approved or declined that preview comes
// down, unless another suggestion on the same branch still waits (one person's
// suggestions share a branch). It never fails or delays the decision's answer
// by more than the look itself: whatever goes wrong, the preview goes with its
// branch or after thirty days all the same.
async function previewSettled(env, repo, sug) {
  try {
    if (!sug?.branch) return;
    const { names } = await shelf(env, repo);
    const { entries } = await shelfEntries(env, names, name => `sug:${name}:`, Infinity);
    let looked = 0;
    for (const entry of entries) {
      if (++looked > 300) return;   // too many to be sure nothing else waits: the preview stays
      const other = await shelfRead(env, entry);
      if (other && other.id !== sug.id && other.status === 'open' && other.branch === sug.branch) return;
    }
    await previewDecided(env, { repo, branch: sug.branch });
  } catch { /* said above */ }
}

async function suggestionDecide(request, env) {
  const { repo, id, approve, note, seen } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // Deciding lands (or buries) someone else's words on the live site — owner only.
  if (!actor.admin) return json({ error: 'admin only' }, 403);
  if (!/^[a-f0-9]{12}$/.test(String(id || '')) || typeof approve !== 'boolean') return json({ error: 'bad request' }, 400);
  const { names } = await shelf(env, repo);
  const found = await shelfFind(env, names, name => `sug:${name}:${id}`);
  if (!found) return json({ error: 'not found' }, 404);
  const sug = found.value;
  if (sug.status !== 'open') return json({ error: 'already decided' }, 409);
  const decided = { by: actor.name, ts: Date.now() };
  if (typeof note === 'string' && note.trim()) decided.note = note.trim().slice(0, 500);

  const settle = async (status) => {
    sug.status = status;
    sug.decided = decided;
    sug.edits = forgetWords(sug.edits);
    delete sug.asked;
    await found.save(sug, { metadata: { decided: true }, ...(sug.assistant && { expirationTtl: ASSISTANT_DECIDED_KEPT }) });
    await waitingDone(env, { names: [repo, ...names], item: suggestionItem(id) });
  };

  if (!approve) {
    await settle('declined');
    await previewSettled(env, repo, sug);
    return json({ suggestion: sug });
  }

  // Approve = the same merge as PATCH /api/v1/edits: fetch the CURRENT page,
  // re-apply the suggestion's edits by key, content-guard fail-closed, PUT with
  // the fresh sha, ONE refetch-and-retry on a sha conflict. On conflict or a
  // guard rejection the suggestion STAYS open so the admin can retry/decline.
  // And it stays open when the words it replaces are no longer the ones it was
  // made over: the answer has the three, and `seen`, which the owner's editor
  // sends back with "Use the suggestion". That yes is good for the words they
  // were shown and no later ones.
  // (A stored suggestion aimed at anything but an HTML page is never applied:
  // the content guard below only speaks for HTML.)
  if (!isHtmlPath(sug.page)) return json({ error: 'suggestions are for HTML pages' }, 422);
  const itok = await installationToken(env, repo);
  if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };
  const readPage = async () => {
    const res = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(sug.page)}`, { headers: h });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`read ${res.status}`);
    return withContent(h, repo, await res.json());
  };
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const cur = await readPage();
      if (!cur) return json({ error: 'page not found' }, 404);
      const source = utf8FromB64(cur.content);
      const since = changedSinceSuggested(source, sug.edits);
      if (since.changed.length && since.seen !== (seen === undefined ? sug.asked : seen)) {
        // An editor from before this sends no `seen`. It reads any 409 as "The
        // page changed while approving. Try again.", and has nothing else to
        // press: so the second try over the same words goes through.
        if (seen === undefined) { sug.asked = since.seen; await found.save(sug); }
        return json({ error: 'The words on the page changed after this was suggested, so nothing was published yet.', code: 'changed', changed: since.changed, seen: since.seen }, 409);
      }
      const { html, applied, skipped } = applyEdits(source, sug.edits);
      if (!applied.length) return json({ error: 'no edits could be applied', skipped }, 422);
      if (html === source) {
        // The page already says this (perhaps the admin made the same edit) —
        // nothing to commit, but the suggestion is honored.
        await settle('approved');
        return json({ suggestion: sug, unchanged: true });
      }
      // Same server-side content guard as every editor write path: the merged
      // document may introduce nothing executable. Fails closed.
      const bad = checkDocumentWrite(source, html);
      if (bad) return json({ error: 'blocked: suggestion would add scripts or executable markup', detail: bad }, 422);
      const put = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(sug.page)}`, {
        method: 'PUT', headers: h,
        body: JSON.stringify({
          message: `Suggestion by ${sug.by}: ${sug.note || sug.page}`,
          content: b64FromUtf8(html), sha: cur.sha,
          // The SUGGESTER keeps authorship of their words; the decide record
          // (stored above) is where the approver is remembered.
          author: { name: `${sug.by}${VIA_KILN}`, email: sug.assistant ? API_COMMIT_EMAIL : EDITOR_COMMIT_EMAIL },
        }),
      });
      if (put.ok) {
        await notePublish(env, repo, { by: actor?.admin ? 'person' : 'editor' });   // a suggestion that is accepted goes onto the site
        const out = await put.json();
        sug.commit = { sha: out.commit?.sha, url: out.commit?.html_url };
        await settle('approved');
        await previewSettled(env, repo, sug);
        return json({ suggestion: sug, applied, skipped });
      }
      const err = await put.json().catch(() => ({}));
      const conflict = put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''));
      if (!conflict) return json({ error: 'commit failed', detail: err.message || String(put.status) }, 502);
    }
    await publishNotTaken(env, repo, 'suggestion');   // after the tries (problems.js)
    return json({ error: 'conflict: the page changed while approving — try again' }, 409);
  } catch {
    return json({ error: 'could not apply the suggestion safely' }, 502);
  }
}

// ─── AI assist (BYO-key, scoped) ─────────────────────────────────────────────
// POST /ai/assist — small, bounded AI surfaces for the editor: revise a text
// field, describe an image (alt text), or draft a new page's fields from a
// one-line brief. The Anthropic key is the SELF-HOSTER'S (wrangler secret
// AI_API_KEY) and never leaves this worker; the browser only ever talks to us.
// AI output is DATA on the same footing as human typing — the editor renders it
// through DOMPurify and stages it through the normal publish pipeline, and the
// server-side sanitize-guard still vets the resulting write. Editors need the
// 'ai' feature grant (it spends the owner's API credit); admins always may.

const AI_API = 'https://api.anthropic.com/v1/messages';
// The small/fast Claude model — right for copy-editing latency and cost.
// Self-hosters can override with the AI_MODEL env var.
const AI_DEFAULT_MODEL = 'claude-haiku-5-5';
const AI_TEXT_KINDS = ['improve', 'shorten', 'tone', 'translate', 'custom'];
// Instruction-bearing kinds: the extra line ("warmer", "Spanish", …) is required.
const AI_INSTRUCTED = ['tone', 'translate', 'custom'];
// Image types the vision API accepts as-is; anything else (avif, svg, …) is 415.
const AI_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
// The system prompt is server-side and non-negotiable — a client can pick the
// task, never the rules the revision plays by.
const AI_SYSTEM = 'You revise website copy. Return ONLY the revised text with no preamble, explanation, or'
  + ' commentary. Preserve any inline HTML tags present in the input. Never introduce scripts, styles, or'
  + " event handlers. Keep the author's meaning and approximate length unless the instruction asks otherwise.";

/** Parse one WHATWG-style IPv4 part: decimal, 0x hex, or 0-prefixed octal. */
function ipv4Part(part) {
  if (/^0x[0-9a-f]*$/i.test(part)) return part.length > 2 ? parseInt(part.slice(2), 16) : 0;
  if (/^0\d+$/.test(part)) return /^0[0-7]+$/.test(part) ? parseInt(part, 8) : NaN;   // "08" is not a number
  if (/^\d+$/.test(part)) return parseInt(part, 10);
  return NaN;
}

/**
 * A host as a 32-bit IPv4 number, the way a URL parser reads it: 1–4 parts,
 * each decimal / hex / octal, the last one filling whatever bytes are left
 * (so 2130706433, 0x7f000001, 017700000001 and 127.1 are all 127.0.0.1).
 * Returns null when the host is not an IPv4 address at all, NaN when it looks
 * like one (its last part is a number) but does not parse.
 */
function ipv4Number(host) {
  const parts = host.split('.');
  if (Number.isNaN(ipv4Part(parts[parts.length - 1]))) return null;   // a name, not an address
  if (parts.length > 4) return NaN;
  const nums = parts.map(ipv4Part);
  if (nums.some(n => Number.isNaN(n))) return NaN;
  const last = nums.pop();
  if (nums.some(n => n > 255) || last >= 256 ** (4 - nums.length)) return NaN;
  return nums.reduce((acc, n, i) => acc + n * 256 ** (3 - i), last);
}

/** IPv6 text (no brackets) as eight 16-bit groups, or null if malformed. */
function ipv6Groups(text) {
  let s = text;
  // A dotted IPv4 tail (::ffff:10.0.0.1) is two groups.
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const v4 = ipv4Number(tail[2]);
    if (v4 === null || Number.isNaN(v4)) return null;
    s = `${tail[1]}${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const groups = (half) => (half === '' ? [] : half.split(':'));
  const head = groups(halves[0]);
  const rest = halves.length === 2 ? groups(halves[1]) : null;
  if (rest !== null && head.length + rest.length > 7) return null;   // "::" stands for at least one group
  const all = rest === null ? head : [...head, ...Array(8 - head.length - rest.length).fill('0'), ...rest];
  if (all.length !== 8) return null;
  if (!all.every(g => /^[0-9a-f]{1,4}$/i.test(g))) return null;
  return all.map(g => parseInt(g, 16));
}

/**
 * SSRF screen for the one URL this worker fetches on a caller's say-so (the
 * alt-text image). True = do NOT fetch. Only public hosts pass:
 *   • names: never localhost, a single-label name, or a private-use suffix
 *   • IPv4 literals in ANY spelling (dotted, decimal, hex, octal, short):
 *     never loopback, RFC 1918, link-local, carrier-grade NAT, or a reserved,
 *     documentation, multicast or broadcast range
 *   • IPv6 literals: global unicast only — so loopback, unique-local (fc00::/7),
 *     link-local (fe80::/10), multicast and every form that wraps an IPv4
 *     address (mapped, NAT64, 6to4, Teredo) are all out
 * Applied to the URL the caller sends AND to every redirect hop. A public name
 * that RESOLVES to a private address is beyond what a URL check can see.
 */
function aiHostBlocked(hostname) {
  let h = String(hostname || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!h) return true;
  if (h.startsWith('[') || h.includes(':')) {
    const g = ipv6Groups(h.replace(/^\[|\]$/g, ''));
    if (!g) return true;                                    // malformed, or carries a zone id
    if ((g[0] & 0xe000) !== 0x2000) return true;           // outside global unicast 2000::/3
    if (g[0] === 0x2002) return true;                       // 6to4 wraps an IPv4 address
    if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0x0db8 || (g[1] & 0xfff0) === 0x0010)) return true;   // Teredo, documentation, ORCHID
    return false;
  }
  const v4 = ipv4Number(h);
  if (v4 !== null) {
    if (Number.isNaN(v4)) return true;
    const inRange = (base, bits) => Math.floor(v4 / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits));
    const ip = (a, b, c, d) => ((a * 256 + b) * 256 + c) * 256 + d;
    return [[ip(0, 0, 0, 0), 8], [ip(10, 0, 0, 0), 8], [ip(100, 64, 0, 0), 10], [ip(127, 0, 0, 0), 8],
      [ip(169, 254, 0, 0), 16], [ip(172, 16, 0, 0), 12], [ip(192, 0, 0, 0), 24], [ip(192, 0, 2, 0), 24],
      [ip(192, 88, 99, 0), 24], [ip(192, 168, 0, 0), 16], [ip(198, 18, 0, 0), 15], [ip(198, 51, 100, 0), 24],
      [ip(203, 0, 113, 0), 24], [ip(224, 0, 0, 0), 4], [ip(240, 0, 0, 0), 4]].some(([base, bits]) => inRange(base, bits));
  }
  if (!h.includes('.')) return true;                        // "intranet", "router"
  return /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa)$/.test(h);
}

/**
 * Validate an /ai/assist body. Pure (no env, no fetch); exported for unit
 * tests. Returns { error } to reject (always a 400), or the normalized
 * request: { kind, text, instruction } | { kind, imageUrl } |
 * { kind, brief, fields:[{key, hint?}] }.
 */
function validateAiAssist(body = {}) {
  const { kind } = body || {};
  if (AI_TEXT_KINDS.includes(kind)) {
    const { text, instruction } = body;
    if (typeof text !== 'string' || !text.trim()) return { error: 'missing text' };
    if (text.length > 8000) return { error: 'text too long' };
    if (AI_INSTRUCTED.includes(kind) && (typeof instruction !== 'string' || !instruction.trim())) {
      return { error: `${kind} needs an instruction` };
    }
    if (instruction !== undefined && instruction !== null
      && (typeof instruction !== 'string' || instruction.length > 200)) {
      return { error: 'bad instruction' };
    }
    return { kind, text, instruction: String(instruction || '').trim() };
  }
  if (kind === 'alt') {
    const raw = body.imageUrl;
    if (typeof raw !== 'string' || !raw || raw.length > 2000) return { error: 'bad imageUrl' };
    let url;
    try { url = new URL(raw); } catch { return { error: 'bad imageUrl' }; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'imageUrl must be http(s)' };
    // SSRF hygiene: this worker fetches the URL — never let it aim at loopback,
    // a private network, or the link-local metadata range. Public image hosts only.
    if (aiHostBlocked(url.hostname)) return { error: 'imageUrl host not allowed' };
    return { kind, imageUrl: url.href };
  }
  if (kind === 'fill') {
    const { brief, fields } = body;
    if (typeof brief !== 'string' || !brief.trim()) return { error: 'missing brief' };
    if (brief.length > 2000) return { error: 'brief too long' };
    if (!Array.isArray(fields) || !fields.length || fields.length > 20) return { error: 'bad fields' };
    const out = [];
    const seen = new Set();
    for (const f of fields) {
      if (!f || typeof f.key !== 'string' || !f.key || f.key.length > 200) return { error: 'every field needs a key' };
      if (seen.has(f.key)) return { error: 'duplicate field key' };
      seen.add(f.key);
      if (f.hint !== undefined && f.hint !== null && (typeof f.hint !== 'string' || f.hint.length > 200)) {
        return { error: 'bad hint' };
      }
      out.push(f.hint ? { key: f.key, hint: f.hint } : { key: f.key });
    }
    return { kind, brief: brief.trim(), fields: out };
  }
  return { error: 'unknown kind' };
}

/** Models wrap answers in fences/quotes when they shouldn't — unwrap the whole-output cases only. */
function aiStripWrapping(s) {
  let t = String(s).trim();
  const fence = /^```[\w-]*\r?\n([\s\S]*?)\r?\n?```$/.exec(t);
  if (fence) t = fence[1].trim();
  if (t.length > 1 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    t = t.slice(1, -1).trim();
  }
  return t;
}

/**
 * One Anthropic Messages call. Returns { text } on success or { status, error }
 * to relay (401→502 'ai key invalid', 429→429, anything else→502). Provider
 * bodies/headers are NEVER echoed to the client — they can restate request
 * metadata — and the key itself never appears in a log or response.
 * `upstream` rides along so a caller can retry a 400 (e.g. a model override
 * that lacks structured outputs) with a simpler payload.
 */
async function aiMessage(env, payload) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), 60000);
  let res;
  try {
    res = await fetch(AI_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.AI_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model: env.AI_MODEL || AI_DEFAULT_MODEL, ...payload }),
      signal: ctl.signal,
    });
  } catch {
    return { status: 502, error: 'ai request failed' };
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 401) return { status: 502, error: 'ai key invalid', upstream: 401 };
    if (res.status === 429) return { status: 429, error: 'ai rate limited — try again in a moment', upstream: 429 };
    return { status: 502, error: 'ai request failed', upstream: res.status };
  }
  const data = await res.json().catch(() => null);
  if (!data || !Array.isArray(data.content)) return { status: 502, error: 'ai request failed' };
  // Safety refusal comes back as HTTP 200 with stop_reason 'refusal'.
  if (data.stop_reason === 'refusal') return { status: 502, error: 'ai declined this request' };
  // Join TEXT blocks only — thinking-enabled model overrides interleave other block types.
  const text = aiStripWrapping(data.content.filter(b => b && b.type === 'text').map(b => b.text).join(''));
  if (!text) return { status: 502, error: 'ai returned nothing' };
  return { text };
}

/**
 * Fetch an image for the vision call: 10s timeout, 3 MB cap, image/* only, and
 * redirects are followed by hand (max 3) so every hop stays on https — a
 * redirect is not allowed to walk the fetch off to plain http or a data: URL —
 * and every hop's host passes the same screen as the URL the caller sent, so a
 * public address cannot bounce the fetch onto a private one.
 * Returns { mediaType, b64 } or { error: 502|415|'host' }.
 */
async function aiFetchImage(imageUrl) {
  const MAX_BYTES = 3 * 1024 * 1024;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort('timeout'), 10000);
  try {
    let url = imageUrl;
    let res = null;
    for (let hop = 0; hop < 4; hop++) {
      if (aiHostBlocked(new URL(url).hostname)) return { error: 'host' };
      res = await fetch(url, { redirect: 'manual', signal: ctl.signal });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('Location');
        if (!loc) return { error: 502 };
        const next = new URL(loc, url);
        if (next.protocol !== 'https:') return { error: 502 };   // no redirects off-https
        url = next.href;
        res = null;
        continue;
      }
      break;
    }
    if (!res || !res.ok) return { error: 502 };
    const type = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return { error: 415 };
    if (!AI_IMAGE_TYPES.includes(type)) return { error: 415 };
    if (Number(res.headers.get('Content-Length') || 0) > MAX_BYTES) return { error: 502 };
    // Read incrementally and bail at the cap — never buffer an oversized body
    // whole just to measure it.
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        try { await reader.cancel(); } catch { /* already closed */ }
        return { error: 502 };
      }
      chunks.push(value);
    }
    if (!total) return { error: 502 };
    return { mediaType: type, b64: bufToB64(concatBytes(...chunks)) };
  } catch {
    return { error: 502 };
  } finally {
    clearTimeout(timer);
  }
}

async function aiAssist(request, env) {
  const body = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(body.repo || '')) return json({ error: 'bad repo' }, 400);
  const actor = await authActor(request, env, body.repo);
  if (!actor) return json({ error: 'unauthorized' }, 401);
  // `features: null` means the client-side default set, which never includes
  // 'ai' — spending the owner's API credit takes an explicit grant.
  if (!actor.admin && !(Array.isArray(actor.features) && actor.features.includes('ai'))) {
    return json({ error: "the 'AI assist' feature is not enabled for your account" }, 403);
  }
  if (!env.AI_API_KEY) return json({ error: 'ai not configured', hint: 'wrangler secret put AI_API_KEY' }, 501);
  const v = validateAiAssist(body);
  if (v.error) return json({ error: v.error }, 400);

  if (AI_TEXT_KINDS.includes(v.kind)) {
    const ask = {
      improve: 'Improve this website copy:',
      shorten: 'Shorten this website copy while keeping its key points:',
      tone: `Rewrite this website copy in this tone: ${v.instruction}`,
      translate: `Translate this website copy to ${v.instruction}:`,
      custom: v.instruction,
    }[v.kind];
    const r = await aiMessage(env, {
      max_tokens: 16000,
      system: AI_SYSTEM,
      messages: [{ role: 'user', content: `${ask}\n\n${v.text}` }],
    });
    if (r.error) return json({ error: r.error }, r.status);
    return json({ text: r.text });
  }

  if (v.kind === 'alt') {
    const img = await aiFetchImage(v.imageUrl);
    if (img.error === 'host') return json({ error: 'imageUrl host not allowed' }, 400);
    if (img.error === 415) return json({ error: 'that URL is not a supported image' }, 415);
    if (img.error) return json({ error: 'could not fetch the image' }, 502);
    const r = await aiMessage(env, {
      max_tokens: 4096,   // the model may think first, and that counts here too
      system: 'You write alt text for website images.',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.b64 } },
          { type: 'text', text: 'Write one concise alt text for this image: plain text only, at most 125 characters, and no "image of" / "picture of" prefix. Describe what matters.' },
        ],
      }],
    });
    if (r.error) return json({ error: r.error }, r.status);
    // Alt is an ATTRIBUTE value: force plain text, one line, sanely bounded.
    const alt = r.text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!alt) return json({ error: 'ai returned nothing' }, 502);
    return json({ alt });
  }

  // kind === 'fill' — draft every field of a new page from a one-line brief.
  // Structured outputs pin the response to exactly the requested keys; the
  // prompt also demands bare JSON so a model override without structured-output
  // support still answers usably on the one retry without the format.
  const schema = { type: 'object', properties: {}, required: v.fields.map(f => f.key), additionalProperties: false };
  for (const f of v.fields) schema.properties[f.key] = { type: 'string' };
  const fillPayload = {
    max_tokens: 16000,
    system: 'You draft the text content for a new web page. Respond with ONLY a JSON object mapping each'
      + ' requested field key to its text. Values are plain text — no HTML tags, no markdown. Match each'
      + " field's role: headlines short and punchy, body copy a sentence or three.",
    messages: [{
      role: 'user',
      content: `Brief: ${v.brief}\n\nFields to write:\n${v.fields.map(f => `- ${f.key}${f.hint ? ` (${f.hint})` : ''}`).join('\n')}`,
    }],
  };
  let r = await aiMessage(env, { ...fillPayload, output_config: { format: { type: 'json_schema', schema } } });
  if (r.error && r.upstream === 400) r = await aiMessage(env, fillPayload);   // model without structured outputs
  if (r.error) return json({ error: r.error }, r.status);
  let parsed = null;
  try { parsed = JSON.parse(r.text); } catch {
    const m = /\{[\s\S]*\}/.exec(r.text);   // prose around the object — dig it out
    if (m) { try { parsed = JSON.parse(m[0]); } catch { /* unparseable */ } }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return json({ error: 'ai returned unusable output' }, 502);
  }
  // Requested keys only, string values only. Null-prototype: a field literally
  // named "__proto__" must stay plain data (same rule as commentCounts).
  const fields = Object.create(null);
  for (const f of v.fields) {
    const val = Object.prototype.hasOwnProperty.call(parsed, f.key) ? parsed[f.key] : undefined;
    if (typeof val === 'string' && val.trim()) fields[f.key] = aiStripWrapping(val).slice(0, 8000);
  }
  if (!Object.keys(fields).length) return json({ error: 'ai returned unusable output' }, 502);
  return json({ fields });
}

// ─── Source mode (generator-built sites) ─────────────────────────────────────
// POST /source/commit|revert|duplicate — the editor edits a rendered value and
// the worker writes the CONTENT FILE it was built from, through a source
// adapter (SOURCE-MODE-SPEC §5; contracts in docs/SOURCE-MODE-IMPL.md). All
// decision logic is pure in worker/source.js; this section is fetch glue only.
// Same actor resolution as /presence, same commit authorship as the /gh proxy,
// same one-retry sha-conflict merge as PATCH /api/v1/edits — a conflict
// re-applies the SAME edits against the re-fetched source (§8.2), so
// concurrent edits to other fields survive.

/**
 * What GitHub answered about one file, with the file's content in it. For a file over 1 MB the answer names the file
 * and leaves the content empty, so that one is read as a blob: an empty page is never taken for the real one.
 */
async function withContent(h, repo, cur) {
  if (typeof cur?.content !== 'string') throw new Error('unreadable content');
  if (cur.content || !cur.size) return cur;
  const res = await fetch(`${GH}/repos/${repo}/git/blobs/${cur.sha}`, { headers: h });
  if (!res.ok) throw new Error(`read ${res.status}`);
  const { content } = await res.json();
  if (!content) throw new Error('unreadable content');
  return { ...cur, content };
}

/** Read one file's contents record at a ref. Returns the JSON, null on 404. */
async function sourceRead(h, repo, file, ref) {
  const res = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(file)}?ref=${ref}`, { headers: h });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`read ${res.status}`);
  return withContent(h, repo, await res.json());
}

/**
 * Where a React app's code brings a picture of its own, for a words file: (segs) => yes or no, from the component as it
 * is at `ref`. No component that reads the file: no, everywhere.
 */
async function ownPictures(h, repo, file, ref) {
  for (const path of componentsOf(file)) {
    const cur = await sourceRead(h, repo, path, encodeURIComponent(ref));
    if (!cur) continue;
    const code = utf8FromB64(cur.content);
    // hero.ts may stand beside hero.tsx, each with a words file of its own.
    if (readsWords(path, code, file)) return (segs) => bringsPicture(path, code, file, segs);
  }
  return () => false;
}
/** What wordsPutBack needs to know for a words file: who asks, and whether the code brings a picture where the earlier version named none. */
async function putBackRules(h, repo, file, ref, actor, then) {
  const bare = isWordsFile(file) && /"src"\s*:\s*""/.test(then);
  return { addresses: !!actor.admin || !hasSectionLimit(actor.keys), ...(bare && { ownPicture: await ownPictures(h, repo, file, ref) }) };
}

/**
 * Is this commit part of the branch's own past? A commit's name says nothing about that: GitHub answers for any commit
 * of any copy (fork) of the repository, also one a stranger made. The branch is then `ahead` of it, or at it.
 */
async function inHistory(h, repo, sha, branch) {
  const res = await fetch(`${GH}/repos/${repo}/compare/${sha}...${refPath(branch)}?per_page=1&page=2`, { headers: h });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`compare ${res.status}`);
  return ['ahead', 'identical'].includes((await res.json())?.status);
}
const NOT_IN_HISTORY = { error: 'That version was never on this site, so it cannot be restored.', code: 'not_in_history' };

/**
 * An invited editor puts an older text back (Markdown, MDX): it may hold no script, handler, frame or running link, and
 * no MDX code, that the file does not hold now. An HTML page has its own check (checkDocumentWrite), a words file too.
 */
function textAdds(file, now, then) {
  if (!/\.(?:md|mdx|markdown)$/i.test(file)) return false;
  const mdx = /\.mdx$/i.test(file);
  return (mdx && (!sameCode(now, then) || addsMdxMarks(now, then))) || markdownProblems([{ pointer: '/body', key: file, value: then }], () => now, { checkFragmentWrite, mdx }).length > 0;
}

/**
 * What an invited editor's change of a content file may not do to the site's build (source.js changesBuild): steer it,
 * add code to an MDX file, or add `{{ … }}` where something other than Astro would fill it in. To Astro that is plain
 * text, so the repository is looked at only when a text adds one. `before` is null for a new entry that is no copy.
 * Answers the sentence that refuses it, or null.
 */
async function buildRefusal(h, repo, ref, file, before, after, { fresh = false, sameKind = true } = {}) {
  if (changesBuild(before, after, { fresh })) return BUILD_SETTING_REFUSED;
  if (/\.mdx$/i.test(file)) {
    // The same code as it was, as Kiln reads it, and nothing new that MDX could read as code (addsMdxMarks).
    const had = sameKind && before ? textUnder(before, file) : '', has = textUnder(after, file);
    if (!sameCode(had, has) || addsMdxMarks(had, has)) return MDX_CODE_REFUSED;
  }
  const steersElsewhere = changesBuild(before, after, { fresh, elsewhere: true });
  if (steersElsewhere || addedBuildTag(before || '', after)) {
    const res = await fetch(`${GH}/repos/${repo}/contents?ref=${encodeURIComponent(ref)}`, { headers: h });
    if (!res.ok) throw new Error(`listing ${res.status}`);
    const top = await res.json();
    if (!Array.isArray(top) || !top.some(f => /^astro\.config\.[cm]?[jt]s$/.test(f.name))) return steersElsewhere ? BUILD_SETTING_REFUSED : BUILD_TAG_REFUSED;
  }
  return null;
}
const textUnder = (text, file) => getAdapter('astro').parse(text, file).body;

/** Whether a file is in the repository at `ref` (a picture a commit is about to name). */
async function repoHas(h, repo, path, ref) {
  const res = await fetch(`${GH}/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, { method: 'HEAD', headers: h });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`look-up ${res.status}`);
  return true;
}

async function sourceCommit(request, env) {
  const body = await request.json().catch(() => ({}));
  // The form for several files. An editor from before it never sends `files`.
  if (body && Array.isArray(body.files)) return sourceCommitSet(request, env, body);
  const { repo, branch = 'main', adapter, file, edits, message } = body;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  if (!/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  const actor = await authActor(request, env, repo);
  const keptNo = keptSourceRefusal(actor, file);
  if (keptNo) return keptNo;
  // Rules 1–3 (actor mode, adapter, path gauntlet, edit shape) — pure.
  const v = validateSourceRequest({ file, edits, adapter, actor }, { isSensitivePath, pathInScope });
  if (v.error) return json({ error: v.error, ...(v.detail !== undefined && { detail: v.detail }) }, v.status);
  const itok = await installationToken(env, repo);
  if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };
  const r = await commitSourceEdits(h, repo, branch, v, {
    message: (typeof message === 'string' && message.trim()) ? message : `Kiln: update ${v.file}`,
    author: `${actor.name}${VIA_KILN}`,
  });
  if (r.status === 200 && !r.body.unchanged && !KILN_BRANCH_RE.test(branch)) await notePublish(env, repo, { by: actor?.admin ? 'person' : 'editor' });
  else if (refusedAfterRetries(r.status)) await publishNotTaken(env, repo, 'source');   // the problem tally (problems.js)
  return json(r.body, r.status);
}

/**
 * One content file's edits checked against the file as it is at `ref` (rules
 * 4 and 5), without writing anything: a field someone else changed since it
 * was read (`moved`), Markdown that would add markup, a picture that is not in
 * the repository, and what the adapter could not apply are each left out with
 * the reason. Shared by the one-file form and a set, so both judge alike.
 * Returns { gone: true } when the file is not there, or
 * { cur, source, moved, content, applied, allSkipped, invalid }.
 */
async function checkSourceFile(h, repo, ref, v, asked, typedSkips) {
  const cur = await sourceRead(h, repo, v.file, ref);
  if (!cur) return { gone: true };
  const source = utf8FromB64(cur.content);
  let parsed = null;
  const currentOf = (e) => { parsed = parsed || v.adapter.parse(source, v.file); return v.adapter.read(parsed, e.pointer); };
  // In a React app's words file the file itself says which places are pictures and links (appPlaces).
  const app = v.adapter.id === 'react' ? appPlaces(asked, v, v.adapter.parse(source, v.file)) : null;
  const runnable = app ? app.edits : asked;
  // A field that no longer says what the editor read was changed by
  // someone else: that edit is left out, with what the file says now, and
  // the rest go through. Looked at again on the retry, against the file
  // as it is then.
  const moved = changedSinceRead(v.adapter, source, v.file, runnable);
  // Markdown may keep the markup it holds and add none (rule 4, second half).
  const marked = markdownProblems(runnable.filter(e => !moved.some(m => m.key === e.key)), currentOf, { checkFragmentWrite, mdx: /\.mdx$/i.test(v.file) });
  // A picture is named only once it is in the repository (rule 4, third part).
  const pics = picturesToCheck(runnable.filter(e => !moved.some(m => m.key === e.key)), v.file, { currentOf, mdx: /\.mdx$/i.test(v.file) });
  if (app) { pics.check.push(...app.check.filter(c => !moved.some(m => m.key === c.key))); pics.skips.push(...app.skips); }
  const missing = [];
  const there = new Map();
  for (const c of pics.check) {
    if (missing.some(m => m.key === c.key)) continue;
    if (!there.has(c.path)) there.set(c.path, await repoHas(h, repo, c.path, ref));
    if (!there.get(c.path)) missing.push({ key: c.key, reason: `picture not found: ${c.path}` });
  }
  // No picture of its own any more, only where the code brings one.
  if (app?.empty.length) {
    const brings = await ownPictures(h, repo, v.file, ref);
    for (const e of app.empty) e.ownPicture = brings(parsePointer(e.pointer));
  }
  const leftOut = new Set([...moved, ...marked, ...pics.skips, ...missing].map(s => s.key));
  const { content, applied, skipped } = v.adapter.applyEdits(source, runnable.filter(e => !leftOut.has(e.key)), v.file);
  const allSkipped = [...typedSkips, ...moved, ...marked, ...pics.skips, ...missing, ...skipped];
  // Cheap pre-commit parse check (§9) — the build is the real judge (§12).
  let invalid = applied.length ? v.adapter.validate(content, v.file) : null;
  if (v.invited && applied.length && !invalid && !isWordsFile(v.file)) invalid = await buildRefusal(h, repo, ref, v.file, source, content);
  return { cur, source, moved, content, applied, allSkipped, invalid };
}

/**
 * The edits of one content file, checked and committed (rules 4 to 6): a
 * typed value of the wrong kind, a field someone else changed since it was
 * read, Markdown that would add markup, a picture that is not in the
 * repository are each left out with the reason, and the rest are written in
 * one commit guarded by the file's sha (tried twice). Shared by
 * /source/commit and a scheduled publish of content files.
 * `v`: { adapter, file, cleanEdits } from validateSourceRequest.
 * Returns { status, body } for the answer.
 */
async function commitSourceEdits(h, repo, branch, v, { message, author, email = EDITOR_COMMIT_EMAIL }) {
  // Rule 4: typed validation skips a bad edit, never the batch (§8.1/§9).
  const typedSkips = typedEditProblems(v.cleanEdits, { safeUrl, checkFragment });
  const badKeys = new Set(typedSkips.map(s => s.key));
  const runnable = v.cleanEdits.filter(e => !badKeys.has(e.key));
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await checkSourceFile(h, repo, branch, v, runnable, typedSkips);
      if (c.gone) return { status: 404, body: { error: SOURCE_FILE_GONE } };
      const { cur, content, applied, allSkipped } = c;
      if (!applied.length) return { status: 422, body: { error: 'no edits could be applied', skipped: allSkipped } };
      if (c.invalid) return { status: 422, body: { error: c.invalid } };
      if (content === c.source) return { status: 200, body: { ok: true, unchanged: true, applied, skipped: allSkipped } };
      const put = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(v.file)}`, {
        method: 'PUT', headers: h,
        body: JSON.stringify({
          message, content: b64FromUtf8(content), branch, sha: cur.sha,
          author: { name: author, email },
        }),
      });
      if (put.ok) {
        const out = await put.json();
        // `parent` is what /source/revert restores to after a failed build (§12).
        return { status: 200, body: { ok: true, file: v.file, commit: { sha: out.commit?.sha, parent: out.commit?.parents?.[0]?.sha || null }, applied, skipped: allSkipped } };
      }
      const err = await put.json().catch(() => ({}));
      const conflict = put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''));
      if (!conflict) return { status: 502, body: { error: 'commit failed', detail: err.message || String(put.status) } };
    }
    return { status: 409, body: { error: 'conflict: the file changed while saving — try again' } };
  } catch {
    return { status: 502, body: { error: 'could not apply edits safely' } };
  }
}

// ─── Several content files as one commit (a "set") ───────────────────────────
// POST /source/commit { repo, branch?, adapter, files: [{ file, edits }], message? }
// POST /source/revert { repo, branch?, toSha, files: [path, ...] }
// One tree built on the head commit that was read, one commit with that one
// parent, and a branch move that is never forced; when the branch moved on in
// between, everything is read and judged again from the new head, once. The
// one-file forms above are untouched. Pure rules: worker/source.js.

const setRefused = (v) => json({ error: v.error, code: v.code, ...(v.file !== undefined && { file: v.file }), ...(v.detail !== undefined && { detail: v.detail }) }, v.status);
// A branch as the routes for a set of files take it. Git lets no part of a branch's name be empty or begin with a
// dot, and neither do these: the name goes into the path of a GitHub address, where "kiln/../main" would be read as
// main (and "../tags/v1" as a tag), past the checks that judged the name as it was written.
const branchNamed = (b) => typeof b === 'string' && /^[\w./-]{1,100}$/.test(b) && !b.split('/').some(part => !part || part.startsWith('.'));
const refPath = (branch) => branch.split('/').map(encodeURIComponent).join('/');

/** The commit a branch points at now, or null when there is no such branch. */
async function branchHead(h, repo, branch) {
  const res = await fetch(`${GH}/repos/${repo}/git/ref/heads/${refPath(branch)}`, { headers: h });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`ref ${res.status}`);
  const out = await res.json();
  if (!/^[a-f0-9]{40}$/.test(out?.object?.sha || '')) throw new Error('unreadable ref');
  return out.object.sha;
}

/**
 * `entries` (tree entries) as one commit on `head`, and the branch moved to it
 * without force. Returns { sha } on success, { moved: true } when the branch is
 * no longer at `head`, or { failed } with what GitHub said.
 */
async function commitTreeOnHead(h, repo, branch, head, entries, { message, author, email }) {
  const base = await fetch(`${GH}/repos/${repo}/git/commits/${head}`, { headers: h });
  if (!base.ok) return { failed: `base ${base.status}` };
  const baseTree = (await base.json())?.tree?.sha;
  const tree = await fetch(`${GH}/repos/${repo}/git/trees`, { method: 'POST', headers: h, body: JSON.stringify({ base_tree: baseTree, tree: entries }) });
  if (!tree.ok) return { failed: (await tree.json().catch(() => ({}))).message || `tree ${tree.status}` };
  const treeSha = (await tree.json()).sha;
  const commit = await fetch(`${GH}/repos/${repo}/git/commits`, { method: 'POST', headers: h, body: JSON.stringify({ message, tree: treeSha, parents: [head], author: { name: author, email } }) });
  if (!commit.ok) return { failed: (await commit.json().catch(() => ({}))).message || `commit ${commit.status}` };
  const sha = (await commit.json()).sha;
  const move = await fetch(`${GH}/repos/${repo}/git/refs/heads/${refPath(branch)}`, { method: 'PATCH', headers: h, body: JSON.stringify({ sha, force: false }) });
  if (move.ok) return { sha };
  // Not a fast-forward: somebody else's commit is on the branch now. Theirs is kept.
  if (move.status === 422 || move.status === 409) return { moved: true };
  return { failed: (await move.json().catch(() => ({}))).message || `move ${move.status}` };
}

async function sourceCommitSet(request, env, body) {
  const { repo, branch = 'main', adapter, files, message } = body;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo', code: 'bad_repo' }, 400);
  if (!branchNamed(branch)) return json({ error: 'bad ref', code: 'bad_ref' }, 400);
  if (body.file !== undefined) return json({ error: 'a set names its files in files, not file', code: 'bad_files' }, 400);
  const actor = await authActor(request, env, repo);
  // A kept site's owner is held to the files Kiln changes for them, file by file, before anything else.
  if (Array.isArray(files) && files.length <= 100) {
    for (const f of files) {
      if (actor && actor.kept && !keptFileWriteAllowed(f && f.file)) return json({ error: KEPT_FILE_NOT_CHANGED, code: 'kept_file', file: typeof f?.file === 'string' ? f.file : '' }, 403);
    }
  }
  const set = validateSourceSet({ files, adapter, actor }, { isSensitivePath, pathInScope });
  if (set.error) return setRefused(set);
  const h = await installationHeaders(env, repo);
  if (!h) return json({ error: 'app not installed on repo', repo }, 503);
  const r = await commitSourceSet(h, repo, branch, set, {
    message: (typeof message === 'string' && message.trim()) ? message : `Kiln: update ${set.files.length} files`,
    author: `${actor.name}${VIA_KILN}`,
  });
  if (r.status === 200 && r.body.commit && !KILN_BRANCH_RE.test(branch)) await notePublish(env, repo, { by: actor?.admin ? 'person' : 'editor' });
  else if (refusedAfterRetries(r.status)) await publishNotTaken(env, repo, 'several');   // the problem tally (problems.js)
  return json(r.body, r.status);
}

/**
 * The checked edits of several content files written as one commit. Every
 * file is read at the same head commit and judged as the one-file form judges
 * it (checkSourceFile); a field somebody else changed stops the whole set
 * before anything is written (planSourceSet). Returns { status, body }.
 */
async function commitSourceSet(h, repo, branch, set, { message, author, email = EDITOR_COMMIT_EMAIL }) {
  const prepared = set.files.map((v) => {
    const typedSkips = typedEditProblems(v.cleanEdits, { safeUrl, checkFragment });
    const bad = new Set(typedSkips.map(s => s.key));
    return { v, typedSkips, runnable: v.cleanEdits.filter(e => !bad.has(e.key)) };
  });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const head = await branchHead(h, repo, branch);
      if (!head) return { status: 404, body: { error: 'branch not found', code: 'no_branch' } };
      const results = [];
      for (const p of prepared) {
        const c = await checkSourceFile(h, repo, head, p.v, p.runnable, p.typedSkips);
        results.push(c.gone ? { file: p.v.file, gone: true } : { file: p.v.file, path: c.cur.path, ...c });
      }
      const plan = planSourceSet(results);
      if (plan.stop) return plan.stop;
      if (!plan.files.length) return { status: 422, body: { error: SET_NOTHING_APPLIED, code: 'nothing_applied', leftOut: plan.leftOut } };
      if (!plan.writes.length) return { status: 200, body: { ok: true, set: true, unchanged: true, commit: null, files: plan.files, leftOut: plan.leftOut } };
      const entries = plan.writes.map(w => ({ path: w.file, mode: '100644', type: 'blob', content: w.content }));
      const out = await commitTreeOnHead(h, repo, branch, head, entries, { message, author, email });
      // `parent` is what /source/revert restores the whole set to after a failed build (§12).
      if (out.sha) return { status: 200, body: { ok: true, set: true, commit: { sha: out.sha, parent: head }, files: plan.files, leftOut: plan.leftOut } };
      if (out.failed) return { status: 502, body: { error: 'commit failed', code: 'commit_failed', detail: out.failed } };
    }
    return { status: 409, body: { error: SET_HEAD_MOVED, code: 'head_moved' } };
  } catch {
    return { status: 502, body: { error: 'could not apply edits safely', code: 'unsafe' } };
  }
}

/**
 * Every file of a set put back as it was at `toSha`, in one commit: the Undo
 * after a set's build failed. The same checks as the one-file revert, file by
 * file, and a kept site's owner held to the files Kiln changes for them.
 */
async function sourceRevertSet(request, env, body) {
  const { repo, branch = 'main', files, toSha } = body;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo', code: 'bad_repo' }, 400);
  if (!branchNamed(branch)) return json({ error: 'bad ref', code: 'bad_ref' }, 400);
  if (body.file !== undefined) return json({ error: 'a set names its files in files, not file', code: 'bad_files' }, 400);
  const actor = await authActor(request, env, repo);
  if (Array.isArray(files) && files.length <= 100) {
    for (const f of files) {
      if (actor && actor.kept && !keptFileWriteAllowed(f)) return json({ error: KEPT_FILE_NOT_CHANGED, code: 'kept_file', file: typeof f === 'string' ? f : '' }, 403);
    }
  }
  const set = validateRevertSet({ files, toSha, actor }, { isSensitivePath, pathInScope });
  if (set.error) return setRefused(set);
  const h = await installationHeaders(env, repo);
  if (!h) return json({ error: 'app not installed on repo', repo }, 503);
  try {
    if (!actor.admin && !(await inHistory(h, repo, toSha, branch))) return json(NOT_IN_HISTORY, 403);
    const olds = [];
    for (const file of set.files) {
      const old = await sourceRead(h, repo, file, toSha);
      if (!old) return json({ error: 'that file does not exist at that commit — nothing to revert to', code: 'not_at_commit', file }, 404);
      olds.push({ file, old, restore: old.content.replace(/\s/g, '') });
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const head = await branchHead(h, repo, branch);
      if (!head) return json({ error: 'branch not found', code: 'no_branch' }, 404);
      const back = [];
      const same = [];
      for (const o of olds) {
        const cur = await sourceRead(h, repo, o.file, head);
        const then = utf8FromB64(o.old.content);
        const words = wordsPutBack(o.file, cur ? utf8FromB64(cur.content) : null, then, await putBackRules(h, repo, o.file, head, actor, then));
        if (words?.error) return json({ error: words.error, code: 'words_not_back', file: o.file }, words.status);
        if (words) { o.restore = b64FromUtf8(words.text); o.listsKept = words.kept; }
        if (cur && cur.content.replace(/\s/g, '') === o.restore) { same.push(o.file); continue; }
        // The same content guard as the one-file revert: nothing that runs which the file does not have now. Fails closed.
        if (!actor.admin) {
          if (isHtmlPath(o.file) && strictUtf8FromB64(o.old.content) === null) return json({ ...NOT_UTF8, file: o.file }, 403);
          const bad = checkDocumentWrite(cur ? utf8FromB64(cur.content) : null, then, { page: isHtmlPath(o.file) });
          if (bad || textAdds(o.file, cur ? utf8FromB64(cur.content) : '', then)) return json({ error: 'That version would add scripts to the page, so only the site owner can restore it.', ...(bad && { detail: bad }), code: 'adds_scripts', file: o.file }, 403);
          if (hasSectionLimit(actor.keys) && isHtmlPath(o.file) && !KILN_BRANCH_RE.test(branch)) {
            const r = sectionWriteRefusal(actor, o.file, { isNew: !cur, oldB64: cur?.content, newB64: o.old.content });
            if (r) return sectionRefused(r, o.file);
          }
        }
        back.push(o);
      }
      const kept = olds.some(o => o.listsKept) ? { lists_kept: true } : {};
      if (!back.length) return json({ ok: true, set: true, unchanged: true, commit: null, files: [], same, ...kept });
      // Each file's bytes exactly as they were: posted as a blob, never re-encoded.
      const entries = [];
      for (const o of back) {
        const blob = await fetch(`${GH}/repos/${repo}/git/blobs`, { method: 'POST', headers: h, body: JSON.stringify({ content: o.restore, encoding: 'base64' }) });
        if (!blob.ok) return json({ error: 'commit failed', code: 'commit_failed', detail: `blob ${blob.status}` }, 502);
        entries.push({ path: o.file, mode: '100644', type: 'blob', sha: (await blob.json()).sha });
      }
      const out = await commitTreeOnHead(h, repo, branch, head, entries, {
        message: `Kiln: revert ${back.length} files to ${toSha.slice(0, 7)}`,
        author: `${actor.name} (via Kiln)`, email: 'kiln-editor@users.noreply.github.com',
      });
      if (out.sha) return json({ ok: true, set: true, commit: { sha: out.sha, parent: head }, files: back.map(o => o.file), same, ...kept });
      if (out.failed) return json({ error: 'commit failed', code: 'commit_failed', detail: out.failed }, 502);
    }
    await publishNotTaken(env, repo, 'revert');   // after the tries (problems.js)
    return json({ error: 'conflict: the site changed while reverting — try again', code: 'head_moved' }, 409);
  } catch {
    return json({ error: 'could not revert safely', code: 'unsafe' }, 502);
  }
}

/** The door every entry request goes through first: the repository, the branch, the token. */
async function sourceDoor(request, env, body) {
  const { repo, branch = 'main' } = body;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return { refused: json({ error: 'bad repo' }, 400) };
  if (!/^[\w./-]{1,100}$/.test(branch)) return { refused: json({ error: 'bad ref' }, 400) };
  const actor = await authActor(request, env, repo);
  return { repo, branch, actor };
}

async function installationHeaders(env, repo) {
  const itok = await installationToken(env, repo);
  return itok ? { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' } : null;
}

/**
 * POST /source/create { repo, branch?, adapter, file, fields, body?, copyOf?, message? }
 * A new entry: a content file that is not there yet, made from `fields` (the
 * collection's required fields, asked for in the editor) and `body`, or a copy
 * of the entry `copyOf` with `fields` written over it. A file that is there
 * is never written over: 409 with ENTRY_EXISTS, and the editor tries another
 * name. Needs the "New posts & pages" grant.
 */
async function sourceCreate(request, env) {
  const body = await request.json().catch(() => ({}));
  const d = await sourceDoor(request, env, body);
  if (d.refused) return d.refused;
  const plan = entryRequest({ file: body.file, fields: body.fields, body: body.body ?? '', copyOf: body.copyOf, adapter: body.adapter, actor: d.actor },
    { isSensitivePath, pathInScope, checkFragment, checkFragmentWrite });
  if (plan.error) return json({ error: plan.error, ...(plan.detail !== undefined && { detail: plan.detail }) }, plan.status);
  if (!hasGrant(d.actor, 'newpost')) return grantRefusal('newpost', plan.file);
  const h = await installationHeaders(env, d.repo);
  if (!h) return json({ error: 'app not installed on repo', repo: d.repo }, 503);
  try {
    if (await repoHas(h, d.repo, plan.file, d.branch)) return json({ error: ENTRY_EXISTS, file: plan.file }, 409);
    let content = plan.content, copied = null;
    if (plan.copyOf) {
      const from = await sourceRead(h, d.repo, plan.copyOf, d.branch);
      if (!from) return json({ error: SOURCE_FILE_GONE }, 404);
      copied = utf8FromB64(from.content);
      const r = plan.adapter.applyEdits(copied, plan.edits, plan.copyOf);
      if (r.skipped.length) return json({ error: 'the copy could not be made', skipped: r.skipped }, 422);
      content = r.content;
    }
    const invalid = plan.adapter.validate(content, plan.file);
    if (invalid) return json({ error: invalid }, 422);
    // An invited editor's new entry holds no code the entry it copies does not hold, and a .md copied to a .mdx makes code of its text.
    const no = d.actor.admin ? null : await buildRefusal(h, d.repo, d.branch, plan.file, copied, content, { fresh: true, sameKind: /\.mdx$/i.test(plan.copyOf || '') });
    if (no) return json({ error: no }, 403);
    const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 200)
      : `Kiln: ${plan.copyOf ? `copy ${plan.copyOf} to` : 'add'} ${plan.file}`;
    const put = await fetch(`${GH}/repos/${d.repo}/contents/${plan.file.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'PUT', headers: h,
      body: JSON.stringify({ message, content: b64FromUtf8(content), branch: d.branch,
        author: { name: `${d.actor.name}${VIA_KILN}`, email: 'kiln-editor@users.noreply.github.com' } }),
    });
    if (put.ok) {
      if (!KILN_BRANCH_RE.test(String(d.branch))) await notePublish(env, d.repo, { by: d.actor?.admin ? 'person' : 'editor' });
      const out = await put.json();
      return json({ ok: true, file: plan.file, commit: { sha: out.commit?.sha, parent: out.commit?.parents?.[0]?.sha || null } });
    }
    const err = await put.json().catch(() => ({}));
    // Taken between the look and the write: never written over.
    if (put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''))) return json({ error: ENTRY_EXISTS, file: plan.file }, 409);
    return json({ error: 'commit failed', detail: err.message || String(put.status) }, 502);
  } catch {
    return json({ error: 'could not add the entry safely' }, 502);
  }
}

/**
 * POST /source/remove { repo, branch?, adapter, file, message? }
 * An entry taken off the site: its file is deleted in one commit. The commit
 * stays in the repository's history, and /source/revert to its parent brings
 * the file back. Needs the "New posts & pages" grant.
 */
async function sourceRemove(request, env) {
  const body = await request.json().catch(() => ({}));
  const d = await sourceDoor(request, env, body);
  if (d.refused) return d.refused;
  const refuse = sourceModeRefusal(d.actor);
  if (refuse) return json({ error: refuse.error }, refuse.status);
  const adapter = getAdapter(body.adapter);
  if (!adapter) return json({ error: 'unknown adapter' }, 400);
  const p = refuseSourcePath(body.file, d.actor, { isSensitivePath, pathInScope }, { adapter });
  if (p.error) return json({ error: p.error }, p.status);
  if (isWordsFile(p.file)) return json({ error: WORDS_FILE_STAYS }, 400);
  if (!hasGrant(d.actor, 'newpost')) return grantRefusal('newpost', p.file);
  const h = await installationHeaders(env, d.repo);
  if (!h) return json({ error: 'app not installed on repo', repo: d.repo }, 503);
  try {
    const cur = await sourceRead(h, d.repo, p.file, d.branch);
    if (!cur) return json({ error: SOURCE_FILE_GONE }, 404);
    const del = await fetch(`${GH}/repos/${d.repo}/contents/${p.file.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'DELETE', headers: h,
      body: JSON.stringify({ message: `Kiln: remove ${p.file}`, sha: cur.sha, branch: d.branch,
        author: { name: `${d.actor.name}${VIA_KILN}`, email: 'kiln-editor@users.noreply.github.com' } }),
    });
    if (del.ok) {
      if (!KILN_BRANCH_RE.test(String(d.branch))) await notePublish(env, d.repo, { by: d.actor?.admin ? 'person' : 'editor' });
      const out = await del.json();
      return json({ ok: true, file: p.file, commit: { sha: out.commit?.sha, parent: out.commit?.parents?.[0]?.sha || null } });
    }
    const err = await del.json().catch(() => ({}));
    if (del.status === 409 || (del.status === 422 && /sha/i.test(err.message || ''))) return json({ error: 'conflict: the file changed while removing it — try again' }, 409);
    return json({ error: 'commit failed', detail: err.message || String(del.status) }, 502);
  } catch {
    return json({ error: 'could not remove the entry safely' }, 502);
  }
}

/**
 * POST /source/fields { repo, branch?, adapter, file, at? } → { format, fields, body, sha }
 * An entry at a glance, now or (`at`, a commit) as it was then: its top-level
 * front matter values and its text. For Page settings, a new entry's
 * neighbours, and History's preview. Same door as /source/read.
 */
async function sourceFields(request, env) {
  const body = await request.json().catch(() => ({}));
  const d = await sourceDoor(request, env, body);
  if (d.refused) return d.refused;
  const keptNo = keptSourceRefusal(d.actor, body.file);
  if (keptNo) return keptNo;
  const v = validateSourceRequest({ file: body.file, edits: [{ pointer: '/body', value: '' }], adapter: body.adapter, actor: d.actor }, { isSensitivePath, pathInScope });
  if (v.error) return json({ error: v.error }, v.status);
  if (body.at !== undefined && !/^[a-f0-9]{40}$/.test(String(body.at))) return json({ error: 'bad at' }, 400);
  const h = await installationHeaders(env, d.repo);
  if (!h) return json({ error: 'app not installed on repo', repo: d.repo }, 503);
  try {
    const cur = await sourceRead(h, d.repo, v.file, body.at || d.branch);
    if (!cur) return json({ error: SOURCE_FILE_GONE }, 404);
    const f = v.adapter.fields(utf8FromB64(cur.content), v.file);
    return json({ ...f, sha: cur.sha });
  } catch {
    return json({ error: 'could not read the file' }, 502);
  }
}

/**
 * POST /source/history { repo, branch?, adapter, file | folder } → { versions: [{ sha, parent, when, who, what }] }
 * The commits that changed one content file, newest first (at most 30), for
 * History. A file that is no longer there still has its history: its last
 * commit is the one that removed it, and /source/revert to that commit's
 * parent brings it back. Same door as /source/read.
 */
async function sourceHistory(request, env) {
  const body = await request.json().catch(() => ({}));
  const d = await sourceDoor(request, env, body);
  if (d.refused) return d.refused;
  // A collection's folder (`folder`) instead of one file: what was removed from it is found there.
  const folder = typeof body.folder === 'string' ? body.folder.replace(/\/+$/, '') : null;
  const asked = folder !== null ? `${folder}/entry.md` : body.file;
  const keptNo = keptSourceRefusal(d.actor, asked);
  if (keptNo) return keptNo;
  const v = validateSourceRequest({ file: asked, edits: [{ pointer: '/body', value: '' }], adapter: body.adapter, actor: d.actor }, { isSensitivePath, pathInScope });
  if (v.error) return json({ error: v.error }, v.status);
  const path = folder !== null ? v.file.slice(0, -'/entry.md'.length) : v.file;
  const h = await installationHeaders(env, d.repo);
  if (!h) return json({ error: 'app not installed on repo', repo: d.repo }, 503);
  try {
    const res = await fetch(`${GH}/repos/${d.repo}/commits?sha=${encodeURIComponent(d.branch)}&path=${encodeURIComponent(path)}&per_page=30`, { headers: h });
    if (!res.ok) return json({ error: 'could not read the history' }, 502);
    const list = await res.json();
    const versions = (Array.isArray(list) ? list : []).map(c => ({
      sha: c.sha, parent: c.parents?.[0]?.sha || null, when: c.commit?.author?.date || c.commit?.committer?.date || null,
      who: String(c.commit?.author?.name || '').replace(/ \(via Kiln(?:, scheduled)?\)$/, ''),
      what: String(c.commit?.message || '').split('\n')[0].slice(0, 200),
    }));
    return json({ versions });
  } catch {
    return json({ error: 'could not read the history' }, 502);
  }
}

/**
 * POST /source/read { repo, branch?, adapter, file, pointer } → { value, sha }:
 * what one field of a content file holds now, as the file has it (an entry's
 * Markdown body, a Markdown field of its front matter). The editor reads a
 * formatted text before it is edited, to match the page to the file and to
 * write back only what changed; YAML stays here, out of the editor. Same
 * door as /source/commit: the actor, the path rules, the adapter.
 */
async function sourceReadField(request, env) {
  const { repo, branch = 'main', adapter, file, pointer } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  if (!/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  const actor = await authActor(request, env, repo);
  const keptNo = keptSourceRefusal(actor, file);
  if (keptNo) return keptNo;
  const v = validateSourceRequest({ file, edits: [{ pointer, value: '' }], adapter, actor }, { isSensitivePath, pathInScope });
  if (v.error) return json({ error: v.error, ...(v.detail !== undefined && { detail: v.detail }) }, v.status);
  const itok = await installationToken(env, repo);
  if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
  try {
    const cur = await sourceRead(h, repo, v.file, branch);
    if (!cur) return json({ error: SOURCE_FILE_GONE }, 404);
    const parsed = v.adapter.parse(utf8FromB64(cur.content), v.file);
    const value = v.adapter.read(parsed, pointer);
    if (value === undefined) return json({ error: 'pointer not found in source' }, 404);
    if (value !== null && typeof value === 'object') return json({ error: 'type mismatch' }, 422);
    return json({ value: value ?? '', sha: cur.sha });
  } catch {
    return json({ error: 'could not read the file' }, 502);
  }
}

async function sourceRevert(request, env) {
  const body = await request.json().catch(() => ({}));
  if (body && Array.isArray(body.files)) return sourceRevertSet(request, env, body);
  const { repo, branch = 'main', file, toSha } = body;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  if (!/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  if (!/^[a-f0-9]{40}$/.test(String(toSha || ''))) return json({ error: 'bad toSha' }, 400);
  const actor = await authActor(request, env, repo);
  const refuse = sourceModeRefusal(actor);
  if (refuse) return json({ error: refuse.error }, refuse.status);
  // A revert restores whatever the failed commit touched — any adapter's
  // editable file or an HTML page, same denylists as /source/commit.
  const p = refuseSourcePath(file, actor, { isSensitivePath, pathInScope }, { anyEditable: true });
  if (p.error) return json({ error: p.error }, p.status);

  const itok = await installationToken(env, repo);
  if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };
  try {
    if (!actor.admin && !(await inHistory(h, repo, toSha, branch))) return json(NOT_IN_HISTORY, 403);
    const old = await sourceRead(h, repo, p.file, toSha);
    if (!old) return json({ error: 'that file does not exist at that commit — nothing to revert to' }, 404);
    // Base64 passed through untouched (whitespace stripped) — exact bytes back.
    let restore = old.content.replace(/\s/g, '');
    for (let attempt = 0; attempt < 2; attempt++) {
      const cur = await sourceRead(h, repo, p.file, branch);
      // The words of a React app: the words go back, the file's keys stay (wordsPutBack).
      const then = utf8FromB64(old.content);
      const words = wordsPutBack(p.file, cur ? utf8FromB64(cur.content) : null, then, await putBackRules(h, repo, p.file, branch, actor, then));
      if (words?.error) return json({ error: words.error }, words.status);
      if (words) restore = b64FromUtf8(words.text);
      const kept = words?.kept ? { lists_kept: true } : {};
      // Deleted at head → the PUT (no sha) recreates it; that IS the revert.
      if (cur && cur.content.replace(/\s/g, '') === restore) {
        return json({ ok: true, file: p.file, unchanged: true, ...kept });
      }
      // `toSha` is whatever the caller names — any commit GitHub can resolve,
      // not necessarily one this site ever published. So an editor's revert
      // gets the same content guard as every other editor write: the restored
      // file may carry no executable markup the current one does not already
      // have. Undoing a text edit passes untouched. Fails CLOSED.
      if (!actor.admin) {
        if (isHtmlPath(p.file) && strictUtf8FromB64(old.content) === null) return json({ ...NOT_UTF8, file: p.file }, 403);
        const bad = checkDocumentWrite(cur ? utf8FromB64(cur.content) : null, then, { page: isHtmlPath(p.file) });
        if (bad || textAdds(p.file, cur ? utf8FromB64(cur.content) : '', then)) return json({ error: 'That version would add scripts to the page, so only the site owner can restore it.', ...(bad && { detail: bad }) }, 403);
        // Section scope: putting an HTML page back changes only the editor's parts of it.
        if (hasSectionLimit(actor.keys) && isHtmlPath(p.file) && !KILN_BRANCH_RE.test(branch)) {
          const r = sectionWriteRefusal(actor, p.file, { isNew: !cur, oldB64: cur?.content, newB64: old.content });
          if (r) return sectionRefused(r, p.file);
        }
      }
      const put = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(p.file)}`, {
        method: 'PUT', headers: h,
        body: JSON.stringify({
          message: `Kiln: revert ${p.file} to ${toSha.slice(0, 7)}`,
          content: restore, branch, ...(cur && { sha: cur.sha }),
          author: { name: `${actor.name} (via Kiln)`, email: 'kiln-editor@users.noreply.github.com' },
        }),
      });
      if (put.ok) {
        const out = await put.json();
        return json({ ok: true, file: p.file, commit: { sha: out.commit?.sha, parent: out.commit?.parents?.[0]?.sha || null }, ...kept });
      }
      const err = await put.json().catch(() => ({}));
      const conflict = put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''));
      if (!conflict) return json({ error: 'commit failed', detail: err.message || String(put.status) }, 502);
    }
    await publishNotTaken(env, repo, 'revert');   // after the tries (problems.js)
    return json({ error: 'conflict: the file changed while reverting — try again' }, 409);
  } catch {
    return json({ error: 'could not revert safely' }, 502);
  }
}

async function sourceDuplicate(request, env) {
  const { repo, branch = 'main', file } = await request.json().catch(() => ({}));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return json({ error: 'bad repo' }, 400);
  if (!/^[\w./-]{1,100}$/.test(branch)) return json({ error: 'bad ref' }, 400);
  const actor = await authActor(request, env, repo);
  const refuse = sourceModeRefusal(actor);
  if (refuse) return json({ error: refuse.error }, refuse.status);
  const p = refuseSourcePath(file, actor, { isSensitivePath, pathInScope }, { anyEditable: true });
  if (p.error) return json({ error: p.error }, p.status);
  if (isWordsFile(p.file)) return json({ error: WORDS_FILE_STAYS }, 400);
  // A copy is a new page or entry: outside every part of a page.
  if (!actor.admin && hasSectionLimit(actor.keys)) return sectionRefused(SECTION_REFUSALS.duplicate, p.file);
  if (!hasGrant(actor, 'newpost')) return grantRefusal('newpost', p.file);   // as for any other new page or entry

  const itok = await installationToken(env, repo);
  if (!itok) return json({ error: 'app not installed on repo', repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };
  try {
    const src = await sourceRead(h, repo, p.file, branch);
    if (!src) return json({ error: SOURCE_FILE_GONE }, 404);
    // Exact byte copy: the base64 goes back out untouched (whitespace stripped).
    const bytes = src.content.replace(/\s/g, '');
    let target = null;
    for (const candidate of duplicateCandidates(p.file)) {
      // Same dir + extension as a file that just passed, so this re-check can
      // only trip on something genuinely odd — refuse loudly, never write it.
      const cp = refuseSourcePath(candidate, actor, { isSensitivePath, pathInScope }, { anyEditable: true });
      if (cp.error) return json({ error: cp.error }, cp.status);
      const probe = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(candidate)}?ref=${branch}`, { headers: h });
      if (probe.status === 404) { target = candidate; break; }
      if (!probe.ok) return json({ error: 'could not find a free name for the copy' }, 502);
    }
    if (!target) return json({ error: 'too many copies of this file — rename or delete one first' }, 409);
    const put = await fetch(`${GH}/repos/${repo}/contents/${encodeURIComponent(target)}`, {
      method: 'PUT', headers: h,
      body: JSON.stringify({
        message: `Kiln: duplicate ${p.file}`,
        content: bytes, branch,
        author: { name: `${actor.name} (via Kiln)`, email: 'kiln-editor@users.noreply.github.com' },
      }),
    });
    if (put.ok) {
      const out = await put.json();
      return json({ ok: true, path: target, commit: { sha: out.commit?.sha, parent: out.commit?.parents?.[0]?.sha || null } });
    }
    const err = await put.json().catch(() => ({}));
    // Raced: someone claimed the probed-free name first.
    const conflict = put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''));
    if (conflict) return json({ error: 'conflict: that name was just taken — try again' }, 409);
    return json({ error: 'commit failed', detail: err.message || String(put.status) }, 502);
  } catch {
    return json({ error: 'could not duplicate safely' }, 502);
  }
}

// ─── People (Google sign-in allowlist) ───────────────────────────────────────
// people:{repo} → [{ email, name, role: 'editor'|'member', days, paths? }]
// `paths` (editors only) limits which file prefixes they may write; [''] = whole site.

async function getPeople(env, repo) {
  const list = await env.KILN.get(`people:${repo}`, 'json');
  if (list) return list;
  // Nothing under this name. The same repository may have people on record
  // under the name it had before a rename or a transfer (KLR-08).
  // followRepo answers with the names the list may be filed under now:
  // another name the repository still has data under, or this one after a
  // move (and the one it is moving from, should the move have been cut short).
  const rec = await followRepo(env, repo);
  for (const name of rec ? [rec.name, ...movingFrom(rec)] : []) {
    const there = await env.KILN.get(`people:${name}`, 'json');
    if (there) return there;
  }
  return [];
}

// One change to a repository's People at a time (savePerson, takePersonOff).
// KV has no way to look and write in one step, so each reads the whole list,
// changes it and writes it back; two at the same moment could each write back
// a list without the other's change, putting a removed person back or losing
// a save. The lock ties the read to the write. It is kept under
// `peoplelock:<name>`, holds only its own time and a random mark (no one's
// address), and is believed for PEOPLE_LOCK_MS: KV keeps nothing for less than
// a minute, so the entry carries its own time. A request that finds it held
// waits a little and looks again; after the last wait it goes on without it,
// as before, so every answer stays as it was. As with Kiln's other KV locks,
// two requests in the very same instant can both take it.
const PEOPLE_LOCK_MS = 10000;
const PEOPLE_LOCK_WAITS = [25, 50, 100, 200, 400, 800, 1200];   // about 2.8 seconds in all

/** Take the lock on the People list filed under `home`: { key, mark }, or null when it could not be had. Never throws. */
async function takePeopleLock(env, home) {
  const key = `peoplelock:${home}`;
  for (let i = 0; ; i++) {
    try {
      const held = await env.KILN.get(key, 'json');
      const age = held ? Date.now() - Number(held.at) : NaN;
      if (!(held && age >= 0 && age < PEOPLE_LOCK_MS)) {
        const mark = crypto.randomUUID();
        await env.KILN.put(key, JSON.stringify({ at: Date.now(), mark }), { expirationTtl: 60 });
        if ((await env.KILN.get(key, 'json'))?.mark === mark) return { key, mark };
      }
    } catch { return null; }   // a lock that cannot be read or written is not waited for
    if (i >= PEOPLE_LOCK_WAITS.length) return null;
    await new Promise(r => setTimeout(r, PEOPLE_LOCK_WAITS[i]));
  }
}

/** Give the lock back, only if it is still this request's. Never throws: a lock left behind is not believed after PEOPLE_LOCK_MS. */
async function dropPeopleLock(env, lock) {
  if (!lock) return;
  try { if ((await env.KILN.get(lock.key, 'json'))?.mark === lock.mark) await env.KILN.delete(lock.key); } catch { /* it runs out by itself */ }
}

/** Run `fn` (a read, change and write of the People list filed under `home`) holding that list's lock. */
async function withPeopleLock(env, home, fn) {
  const lock = await takePeopleLock(env, home);
  try { return await fn(); } finally { await dropPeopleLock(env, lock); }
}

/** The name a repository's people are filed under: `repo` itself, unless the
 *  same repository already has a list under another of its names. Writes go
 *  there too, so one repository never ends up with two lists. */
async function peopleHome(env, repo) {
  if (await env.KILN.get(`people:${repo}`)) return repo;
  const rec = await followRepo(env, repo);
  return rec ? rec.name : repo;
}

/**
 * The spelling of `repo` the dashboard hands getPeople, savePerson and
 * takePersonOff, so that it reads and writes the very list the editor reads.
 * The editor asks by the name in the site's kiln-config.js, which may differ
 * in letter case from the name on the dashboard's site row. It reads
 * `people:<its name>` when that list exists, and otherwise follows the
 * repository's record (`rid:<id>`, written by the first sign-in or push check
 * that saw the repository) to the name its things are filed under, which it
 * does from any spelling of that name. So, among the spellings that differ
 * from `repo` only in letter case (the record's, the row's, GitHub's, all
 * lower case):
 *   - the one a list is filed under;
 *   - with no record yet, lists under every spelling are looked for by key,
 *     letter case aside (a list made before repository records began, whose
 *     owner has not opened the editor since, may be under any of them);
 *   - with no list at all, the record's name, which the editor follows, or
 *     else `repo`, which the caller then puts on record (admitRepo).
 * `seen` is GitHub's word on the repository ({ id, name }), or null.
 * Answers { name }, or { refused: 'two_lists' } when lists are filed under two
 * spellings and which one the editor reads cannot be told, or
 * { refused: 'not_now' } when KV could not be read. Reads only.
 */
async function peopleName(env, repo, seen) {
  try {
    const lower = String(repo).toLowerCase();
    const same = (n) => typeof n === 'string' && n.toLowerCase() === lower;
    const rec = seen && Number.isInteger(seen.id) ? await env.KILN.get(`rid:${seen.id}`, 'json') : null;
    const filed = rec && typeof rec.name === 'string' ? rec.name : null;
    const found = new Set();
    for (const n of new Set([filed, repo, seen && seen.name, lower].filter(same))) {
      if (await env.KILN.get(`people:${n}`)) found.add(n);
    }
    if (!filed) {
      // Nothing on record yet (so this runs once a repository: the caller then puts it on record).
      const other = await peopleSpellings(env.KILN, repo);
      if (!other) return { refused: 'not_now' };
      for (const n of other) found.add(n);
    }
    if (found.size > 1) return { refused: 'two_lists' };
    if (found.size === 1) return { name: [...found][0] };
    return { name: filed && same(filed) ? filed : repo };
  } catch (err) {
    console.error('people name not settled', String(err && err.message || err));
    return { refused: 'not_now' };
  }
}

// How many pages of keys peopleSpellings reads for one first letter before it gives up.
const PEOPLE_SPELLING_PAGES = 10;

/** The names People lists are filed under that are `repo` in another letter case: KV keys are
 *  matched exactly, so the keys that begin with either case of its first letter are read.
 *  null when there were more than PEOPLE_SPELLING_PAGES pages of them. */
async function peopleSpellings(kv, repo) {
  const want = `people:${repo}`.toLowerCase();
  const out = [];
  for (const prefix of new Set([`people:${repo[0].toLowerCase()}`, `people:${repo[0].toUpperCase()}`])) {
    let cursor, pages = 0;
    do {
      if (++pages > PEOPLE_SPELLING_PAGES) return null;
      const page = await kv.list({ prefix, cursor });
      for (const k of page.keys) if (k.name.toLowerCase() === want) out.push(k.name.slice('people:'.length));
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
  }
  return out;
}

async function peopleList(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  return json({ people: await getPeople(env, repo), googleConfigured: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), aiConfigured: !!env.AI_API_KEY });
}

// Menu features an admin can grant an editor. People/settings stay owner-only.
const GRANTABLE_FEATURES = ['menu', 'findreplace', 'newpost', 'pagesettings', 'history', 'schedule', 'draft', 'makeeditable', 'comments', 'ai', 'blocks', 'theme'];
// What an editor has when the owner never chose: the same list the editor
// bundle falls back to (EDITOR_DEFAULT_FEATURES in src/editor/main.js).
const DEFAULT_FEATURES = ['pagesettings', 'history', 'draft'];
const GRANT_LABEL = { theme: 'the Theme tool', newpost: 'adding a new page', draft: 'saving drafts', schedule: 'scheduling', comments: 'comments' };

/** Does this editor session (or actor) hold a tool grant? The owner holds all. */
function hasGrant(who, feature) {
  if (who.admin) return true;
  return (Array.isArray(who.features) ? who.features : DEFAULT_FEATURES).includes(feature);
}
function grantRefusal(feature, path) {
  return json({ error: `your access does not include ${GRANT_LABEL[feature]}`, code: 'grant_required', grant: feature, ...(path ? { path } : {}) }, 403);
}
/**
 * The grant a file write needs, or null. Hiding a button in the editor is not
 * a permission, so the worker holds each write to the grant behind its tool:
 *   a stylesheet            → Theme
 *   a page that is new      → New post / page (on a branch that is published;
 *                             kiln scratch branches hold drafts and previews)
 *   anything on kiln-drafts → Drafts
 * Menu, Find & replace, Page settings, History, Blocks and Make editable end
 * in an ordinary edit of a page the editor may already change, so there is no
 * separate write to hold back for them. `branch` undefined = not known yet.
 */
function writeGrantNeeded(who, path, { adds = false, branch } = {}) {
  if (branch === 'kiln-drafts' && !hasGrant(who, 'draft')) return 'draft';
  if (editorFileKind(path) === 'css' && !hasGrant(who, 'theme')) return 'theme';
  const scratch = typeof branch === 'string' && KILN_BRANCH_RE.test(branch);
  if (adds && branch !== undefined && !scratch && isHtmlPath(path) && !hasGrant(who, 'newpost')) return 'newpost';
  return null;
}

async function peopleUpsert(request, env) {
  const body = await request.json().catch(() => ({}));
  const { repo } = body;
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  return savePerson(env, repo, body);
}

/**
 * Add one person to a repository's People, or change what they may do: the
 * one piece of code behind the editor's POST /admin/people and the dashboard's
 * POST /cloud/sites/people. The caller has already decided the asker may
 * change this repository's People. Answers { ok, person } or a 400.
 */
async function savePerson(env, repo, { email, name, role, days, paths, keys, features, mode } = {}) {
  const addr = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return json({ error: 'bad email' }, 400);
  if (!['editor', 'member'].includes(role)) return json({ error: 'bad role' }, 400);
  const person = {
    email: addr,
    name: String(name || addr.split('@')[0]).slice(0, 64),
    role,
    days: Number(days) === 0 ? 0 : Math.min(Math.max(Number(days) || 30, 1), 360),  // 0 = never expires
  };
  if (role === 'editor') {
    person.paths = normalizePaths(paths);
    // Section scope: data-cms key prefixes this editor may edit. The editor UI
    // greys out everything else, and the worker holds every page write to
    // them too (section-scope.js: the /gh proxy, git-data commits, schedules).
    const k = normalizePaths(keys).filter(x => x !== '');
    if (k.length) person.keys = k.slice(0, 50);
    // Per-editor feature grants (which menu tools they can use). Sanitized to the
    // known-grantable set; empty/undefined → a sensible default applied client-side.
    if (Array.isArray(features)) person.features = features.filter(f => GRANTABLE_FEATURES.includes(f));
    // Suggest-mode: this editor's Publish becomes a suggestion an admin reviews
    // (enforced by the /gh proxy — see suggestWriteViolation). Review-mode: a
    // comment-only seat — every proxy write is refused. Only these two literals
    // are stored; any other value means normal direct publishing.
    if (mode === 'suggest' || mode === 'review') person.mode = mode;
  }
  const home = await peopleHome(env, repo);
  // Read, change and write back under the list's lock, so a removal made at the same moment is not undone.
  await withPeopleLock(env, home, async () => {
    const people = (await getPeople(env, home)).filter(p => p.email !== addr);
    people.push(person);
    await env.KILN.put(`people:${home}`, JSON.stringify(people));
  });
  // Purge this person's live editor sessions so a scope/role/feature change
  // takes effect immediately — the frozen `paths` in an old esess would
  // otherwise keep their previous access until it expired (up to 360 days).
  // (Under each name the repository has sessions for.)
  for (const r of new Set([repo, home, ...(await shelf(env, home)).names])) {
    await purgeEditorSessions(env, r, addr);
    await purgeMemberSessions(env, r, addr);
  }
  return json({ ok: true, person });
}

/** Delete every live esess for one person on one repo (scope change / removal). */
const purgeEditorSessions = (env, repo, addr) => clearSessions(env, 'esess:', repo, addr);

// How many sessions without a note of whose they are one request reads: a request may ask the store about a thousand times.
const UNMARKED_SESSIONS_READ = 300;

/** Whose session a key is, kept beside it so that a listing answers it: a hash of the repository and the address. */
const sessionMark = async (repo, addr) => ({ of: (await sha256Hex(`${String(repo).toLowerCase()} ${String(addr || '').toLowerCase()}`)).slice(0, 32) });

/**
 * Clear away the sessions one person holds on one repository. This is tidying: what a session opens is judged by the
 * People list each time it is used (editorSession, memberCheck), so a removal has worked before this begins, and it
 * never fails because of this. A session made since they carry a mark is found by the listing alone; older ones are
 * read one by one, up to a number.
 */
async function clearSessions(env, prefix, repo, addr) {
  try {
    const { of } = await sessionMark(repo, addr);
    let cursor, read = 0;
    do {
      const page = await env.KILN.list({ prefix, cursor });
      for (const k of page.keys) {
        let theirs = k.metadata?.of === of;
        if (!k.metadata?.of && read < UNMARKED_SESSIONS_READ) {
          read++;
          const v = await env.KILN.get(k.name, 'json');
          theirs = !!v && v.repo === repo && v.email === addr;
        }
        if (theirs) await env.KILN.delete(k.name);
      }
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
  } catch (e) { console.warn(JSON.stringify({ evt: 'sessions_not_cleared', detail: String(e?.message || e).slice(0, 160) })); }
}

async function peopleRemove(request, env) {
  const { repo, email } = await request.json().catch(() => ({}));
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  return dropPerson(env, repo, email);
}

/**
 * Take one person off a repository's People, end their sessions and drop the
 * changes they had set to publish later: the one piece of code behind the
 * editor's POST /admin/people/remove and the dashboard's POST
 * /cloud/sites/people/remove. The caller has already decided the asker may.
 * The editor's answer is always { ok: true }; the dashboard's code calls
 * takePersonOff, which says whether the person was on the list.
 */
async function dropPerson(env, repo, email) {
  await takePersonOff(env, repo, email);
  return json({ ok: true });
}

/** dropPerson's work. Answers { removed }: whether `email` was on the list. */
async function takePersonOff(env, repo, email) {
  const addr = String(email || '').trim().toLowerCase();
  const home = await peopleHome(env, repo);
  // Read, change and write back under the list's lock, so a save made at the same moment does not put them back.
  let had = [], people = [];
  await withPeopleLock(env, home, async () => {
    had = await getPeople(env, home);
    people = had.filter(p => p.email !== addr);
    await env.KILN.put(`people:${home}`, JSON.stringify(people));
  });
  // Under each name the repository has sessions for (the one asked with, the
  // one its list is filed under when that differs, and any a move after a
  // rename has not finished with).
  const names = new Set([repo, home, ...(await shelf(env, home)).names]);
  // Revoke any active editor sessions for this person immediately (not just future sign-ins).
  for (const r of names) await purgeEditorSessions(env, r, addr);
  // A member's sign-in lives in a cookie their site signed; ending its record
  // here is what makes the site's gate turn them away at its next check.
  for (const r of names) await purgeMemberSessions(env, r, addr);
  // Also drop any pending scheduled posts this person created.
  for (const s of (await schedulesNoted(env)).all) if (names.has(s.repo) && s.by === addr) await env.KILN.delete(s.name);
  return { removed: people.length !== had.length };
}

// ─── Google sign-in ──────────────────────────────────────────────────────────

function googleReady(env) {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

async function googleLogin(url, env) {
  if (!googleReady(env)) {
    return html(`<h1>Google sign-in isn't set up yet</h1>
      <p>The site owner needs to add <code>GOOGLE_CLIENT_ID</code> and
      <code>GOOGLE_CLIENT_SECRET</code> to this worker. See the Kiln README.</p>`, 503);
  }
  const origin = url.searchParams.get('origin') || '';
  const returnTo = wayBack(url.searchParams.get('return_to'));
  const repo = url.searchParams.get('repo') || '';
  if (!(await originAllowed(env, origin))) return originRefused(env, origin);
  if (!returnTo.startsWith('/') || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return html('<h1>Bad request</h1>', 400);
  if (!(await originServesRepo(env, origin, repo))) {
    await noteSecurity(env, { kind: 'cross_account', repo, detail: 'origin_repo' });   // the security log (security-log.js)
    return html('<h1>This sign-in link is for a different site</h1><p>The address in the link does not belong to the site it asks to sign you in to, so nothing happened. Sign in from the site itself.</p>', 403);
  }

  const nonce = crypto.randomUUID();
  await env.KILN.put(`gstate:${nonce}`, JSON.stringify({ origin, returnTo, repo }), { expirationTtl: 600 });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${selfOrigin(url, env)}/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state: nonce,
    prompt: 'select_account',
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}

/**
 * Google's last step, for both ways in (a site's editors and members below,
 * and Kiln's dashboard in cloud.js): the code Google sent the person back
 * with is swapped for who they are. Answers { info } for a token made for
 * this service whose address Google has confirmed, or { trouble }, the page
 * to show (signin-trouble.js), already logged.
 */
async function googleIdentity(url, env, code) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${selfOrigin(url, env)}/google/callback`,
      grant_type: 'authorization_code',
    }),
  });
  const tok = await tokenRes.json().catch(() => null);
  if (!tok || !tok.id_token) {
    const trouble = googleTrouble({ status: tokenRes.status, tok });
    console.warn(troubleLog('google', trouble, { status: tokenRes.status, tok }));
    await noteProblem(env, { kind: 'signin_not_finished', detail: `google_${trouble.code}` });   // the problem tally (problems.js)
    return { trouble };
  }

  // Google validates the token's signature for us; we check it's OUR token.
  const infoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tok.id_token)}`);
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok || info.aud !== env.GOOGLE_CLIENT_ID || info.email_verified !== 'true') return { trouble: UNCONFIRMED_GOOGLE };
  return { info };
}

async function googleCallback(url, env, request) {
  const code = url.searchParams.get('code');
  const nonce = url.searchParams.get('state');
  if (!code || !nonce) {
    // A person who pressed Cancel at Google on the way to the dashboard comes
    // back with their state and no code: they get the dashboard's page.
    const waiting = nonce ? await env.KILN.get(`gstate:${nonce}`, 'json') : null;
    if (waiting && waiting.for === 'dashboard') {
      await env.KILN.delete(`gstate:${nonce}`);
      return signInOver(url, await googleDashboardSignIn(env, waiting, { page: html }));
    }
    return html(troubleBody(HALF_A_SIGN_IN), HALF_A_SIGN_IN.status);
  }
  const state = await env.KILN.get(`gstate:${nonce}`, 'json');
  if (!state) return html(troubleBody(STALE_SIGN_IN), STALE_SIGN_IN.status);
  await env.KILN.delete(`gstate:${nonce}`);

  // A sign-in to Kiln's dashboard (cloud.js, /cloud/login/google) comes back
  // to this same address, so that Google needs no second one on its list.
  if (state.for === 'dashboard') {
    // Only the browser the sign-in was started in may finish it
    // (signin-trouble.js). In any other, nobody is signed in, Google is not
    // asked who they are, and the person gets the dashboard's page that says
    // the sign-in did not finish.
    if (!startedHere(request, url, nonce)) return googleDashboardSignIn(env, state, { page: html, identity: async () => ({ trouble: STARTED_ELSEWHERE }) });
    return signInOver(url, await googleDashboardSignIn(env, state, { page: html, identity: () => googleIdentity(url, env, code) }));
  }

  const who = await googleIdentity(url, env, code);
  if (who.trouble) return html(troubleBody(who.trouble, { origin: state.origin }), who.trouble.status);
  const info = who.info;
  return signInAtSite(env, state, { email: String(info.email).toLowerCase(), name: info.name, sub: info.sub });
}

/**
 * The end of every sign-in at a site by a person without GitHub, once Kiln
 * knows an address that is theirs: Google confirmed it (googleCallback), or
 * the person opened the link or typed the code Kiln sent to it (the email
 * sign-in below). `state` is where the sign-in was started: { origin,
 * returnTo, repo }. `who` is { email, name, sub }: the address, lower-cased;
 * the name Google gave, if any; Google's id for the person, which an email
 * sign-in does not have. One copy, so the two ways in give the same person
 * the same session.
 */
async function signInAtSite(env, state, who) {
  const info = { name: who.name || null, sub: who.sub || null };
  // Checked again here: the site's address may have changed hands in the
  // minutes since the sign-in was started.
  if (!(await originServesRepo(env, state.origin, state.repo))) return html('<h1>This sign-in link is for a different site</h1><p>The address in the link does not belong to the site it asks to sign you in to, so nothing happened. Sign in from the site itself.</p>', 403);

  const email = who.email;

  // The owner of a site whose files Kiln keeps has no GitHub account, so this
  // button is their way back in at the site. They get the owner session that
  // "Edit site" in the dashboard makes (cloud.js, keptOwnerAtSite), and
  // they get it whether or not they are also on the list of people. Nobody
  // else is answered there: they go on to the list, as before. Such an owner
  // is known by Google's id for them, or, after an email sign-in, by the
  // address it confirmed (the same rule as the dashboard's email sign-in).
  const own = await keptOwnerAtSite(env, { sub: info.sub, email, name: info.name, repo: state.repo, origin: state.origin, returnTo: state.returnTo }, { editorSession: keptEditorSession });
  if (own && own.url) return Response.redirect(own.url, 302);
  if (own) {
    return html(`<h1>${esc(own.title)}</h1>
      <p>You signed in as <strong>${esc(email)}</strong>. ${esc(own.words)}</p>
      <p><a class="btn" href="${esc(own.dashboard)}">Open your dashboard</a></p>
      <p><a href="${esc(state.origin + state.returnTo)}">Back to the site</a></p>`, own.status);
  }

  const person = (await getPeople(env, state.repo)).find(p => p.email === email);
  if (!person) {
    return html(`<h1>You're not on the list (yet)</h1>
      <p>You signed in as <strong>${esc(email)}</strong>, but the owner of this site
      hasn't added that address. Ask them to add you under <em>People &amp; access</em>,
      in the Kiln menu on their site, then try again.</p>
      <p><a class="btn" href="${esc(state.origin + state.returnTo)}">Back to the site</a></p>`, 403);
  }

  // The list the person is on is one repository's: the one the name it is
  // filed under is on record as. If that name now answers as another
  // repository, nobody is signed in. A session made now would be refused at
  // its first use, and the person is better told why here.
  const { home } = await shelf(env, state.repo);
  const rid = await idOnRecord(env, home);
  if (rid !== null && await answersAsAnother(env, home, rid)) {
    return html(`<h1>Nobody can be signed in to this site right now</h1>
      <p>You signed in as <strong>${esc(email)}</strong>, and that address is on the list.
      But this site is set up for a repository that is no longer the one its name
      points to: the name now belongs to a different repository. Until the site's
      owner corrects that, nobody is signed in here, so that nothing is saved to the
      wrong place.</p>
      <p>Ask the owner to run <code>kiln doctor</code>. It says what to change.</p>
      <p><a class="btn" href="${esc(state.origin + state.returnTo)}">Back to the site</a></p>`, 403);
  }

  const displayName = person.name || info.name || email.split('@')[0];
  if (person.role === 'editor') {
    const session = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
    const exp = person.days ? Date.now() + person.days * 24 * 3600 * 1000 : null;  // days:0 = never
    // The session is filed under the name the repository's things are under
    // (`home`), so there is never one that only an old name knows about, and
    // it carries that repository's id: each use checks that the name still
    // answers as it. The site is told the name it asked with (below): that
    // is what its editor compares.
    await env.KILN.put(`esess:${session}`,
      JSON.stringify({ repo: home, name: displayName, role: 'editor', email, paths: person.paths || [''], keys: person.keys || [], features: person.features || null, mode: person.mode === 'suggest' || person.mode === 'review' ? person.mode : null, created: Date.now(), exp, ...(rid !== null && { rid }) }),
      { metadata: await sessionMark(home, email), ...(person.days && { expirationTtl: person.days * 24 * 3600 }) });
    const fp = { 'kiln-esession': session, 'kiln-name': displayName, 'kiln-repo': state.repo };
    if (exp) fp['kiln-exp'] = String(exp);
    const frag = new URLSearchParams(fp);
    return Response.redirect(`${state.origin}${state.returnTo}#${frag}`, 302);
  }

  // Member: hand the site a one-time code it can exchange for its own cookie.
  // The code is BOUND to the repo whose member-list authorized it and the origin
  // it was minted for — googleClaim re-derives the authoritative repo for that
  // origin and rejects a mismatch, so a member of repo A can't mint a code and
  // have it redeemed as a member of an unrelated paid site B (cross-tenant bypass).
  const gcode = crypto.randomUUID().replaceAll('-', '');
  await env.KILN.put(`gcode:${gcode}`,
    JSON.stringify({ name: displayName, days: person.days, repo: state.repo, origin: state.origin, email }),
    { expirationTtl: 300 });
  const dest = state.returnTo.startsWith('/members') ? state.returnTo : '/members/';
  return Response.redirect(
    `${state.origin}/members-login.html?to=${encodeURIComponent(dest)}#kiln-gcode=${gcode}`, 302);
}

// ─── Email sign-in ───────────────────────────────────────────────────────────
// For a person on a site's list who would rather not use Google, or whose
// address has no Google account. Kiln sends the address a link and a 6-digit
// code. Opening the link and pressing Sign in, or typing the code in the
// window that asked for it, shows that the address is theirs, as Google's
// confirmation does; signInAtSite then does the rest, the same for both.
// Nothing is a password, and no secret is kept: KV holds SHA-256 hashes of
// the link's token and of the asking window's id, for 15 minutes.
//
//   elink:<sha256(token)>      { origin, returnTo, repo, email, req: <sha256(window id)>, exp }
//   ecode:<sha256(window id)>  { origin, returnTo, repo, email, code: <sha256(window id:code)>, link: <sha256(token)>, tries, exp }
//   ecount:<sha256(address)>   { n, until }: links asked for one address in the last 15 minutes
//   ecountday:<sha256(address)> { n, until }: and in the last 24 hours; past EMAIL_LINKS_PER_DAY an email carries the link and no code
//
// An address that is not on the list gets the very same page, and its window
// an ecode record with no code and no address, so a typed code is answered
// as a wrong one is for a real request. Nothing is sent to it.
//
// The same pages sign a person in to the Kiln dashboard when they were opened
// with for=dashboard (the dashboard's "Get a sign-in link by email"). Then
// every address is sent a link, because signing in with a new one makes an
// account (cloud.js, emailDashboardSignIn), and the records carry
// { for: 'dashboard', dash } where a site's carry its origin, page and repo.

const EMAIL_SIGN_IN_SECONDS = 15 * 60;
const EMAIL_CODE_TRIES = 5;
const EMAIL_LINKS_PER_CONNECTION = 30;   // in an hour, from one home, office or server
const NEW_ADDRESSES_AN_HOUR = 200;       // sign-in emails to addresses with no account yet, for the whole service
const NEW_ADDRESSES_A_DAY = 600;
const NEW_ADDRESSES_EACH = 3;            // of the second half of each of those two: to one home, office or server
const DAY_MS = 24 * 3600e3;
const EMAIL_LINKS_PER_ADDRESS = 3;   // in any 15 minutes, counted for every address asked for
// And in any 24 hours, the links that come with a code. Three every 15 minutes with five tries each would
// let someone make 1,440 guesses a day at the codes sent to one person; eight a day is 40, a chance of
// about one in 25,000 a day. Past the eighth a link is still sent, with no code: the count is kept for an
// address whoever asks, so refusing outright would let a stranger who knows an address keep its owner from
// signing in for a day with eight requests. The link itself cannot be guessed, and only the inbox sees it.
// The number is EMAIL_LINKS_PER_DAY of address.js: a link that confirms an address is counted with these.

const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
/** Six digits, each of the million equally likely. */
function sixDigits() {
  const top = Math.floor(0x100000000 / 1e6) * 1e6;
  let n;
  do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= top);
  return String(n % 1e6).padStart(6, '0');
}
const siteWords = (origin) => { try { return new URL(origin).host; } catch { return 'this site'; } };
const secondsLeft = (exp) => Math.max(60, Math.ceil((exp - Date.now()) / 1000));
const placeFields = (place) => (place.for ? `<input type="hidden" name="for" value="dashboard">${place.join ? `<input type="hidden" name="join" value="${esc(place.join)}">` : ''}${place.way ? `<input type="hidden" name="way" value="${esc(place.way)}">` : ''}`
  : [['origin', 'origin'], ['return_to', 'returnTo'], ['repo', 'repo']].map(([name, k]) => `<input type="hidden" name="${name}" value="${esc(place[k])}">`).join(''));
const askAgainLink = (place) => (place.for ? `/email/login?for=dashboard${place.join ? `&join=${place.join}` : ''}${place.way ? `&way=${encodeURIComponent(place.way)}` : ''}` : `/email/login?${new URLSearchParams({ origin: place.origin, return_to: place.returnTo, repo: place.repo })}`);
const backToSite = (place) => (place.for ? `<p><a href="${esc(place.dash)}">Back to the Kiln dashboard</a></p>` : `<p><a href="${esc(place.origin + place.returnTo)}">Back to the site</a></p>`);
const dashboardPlace = (env) => ({ for: 'dashboard', dash: env.CLOUD_DASHBOARD || 'https://app.kilncms.com' });
/** The look of a page of the sign-in by email: the card in the middle, and over the heading what one signs in to. */
const mailLook = (place) => ({ mid: true, kick: place && place.for ? 'Kiln Cloud' : place && place.origin ? siteWords(place.origin) : '' });

const emailOff = (place) => `<h1>Email sign-in is not set up on this service</h1>
  <p>This Kiln service cannot send email, so it cannot send sign-in links. ${place.for
    ? 'Go back to the Kiln dashboard and use Continue with Google or Continue with GitHub.'
    : "Go back and use Continue with Google, or ask the site's owner how to sign in."}</p>${place.for ? backToSite(place) : ''}`;
/** These two are the dashboard's only: any address may sign in there, so saying that an email did not go tells nobody who is on a site's list. */
const ADDRESS_BLOCKED = 'We cannot send email to that address, usually because an earlier email to it came back. Use another address, or go back to the Kiln dashboard and use Continue with Google or Continue with GitHub.';
const emailNotSent = (place) => `<h1>We could not send the email</h1>
  <p>The email with your sign-in link could not be sent just now. Go back to the Kiln dashboard and use Continue with Google or Continue with GitHub, or try again later.</p>${backToSite(place)}`;
const linkGone = (place) => `<h1>This sign-in link no longer works</h1>
  <p>A sign-in link works once, for 15 minutes. This one has been used or has run out.</p>
  <p>To get a new one, go back to ${place && place.for ? 'the Kiln dashboard' : "the site's sign-in page"} and press Get a sign-in link by email.</p>${place && place.for ? backToSite(place) : ''}`;
const codeGone = (place) => `<h1>This code no longer works</h1>
  <p>A code works once, for 15 minutes, in the window that asked for it. This one has been used or has run out.</p>
  <p><a class="btn" href="${esc(askAgainLink(place))}">Ask for a new link</a></p>`;

/** No copy kept by the browser or anything between, and the page's address told to no other. */
function privatePage(res) {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}

/**
 * Where a sign-in by email is for, read from the asking page's address or
 * form: the site's address, the page to go back to, and the repository.
 * Checked as googleLogin checks them. Answers { place } or { res }, the
 * page that says why not.
 */
async function emailPlace(env, get) {
  // A sign-in to the dashboard goes back to this service's own setting: nothing in the request can name another place.
  // `join`: the person is showing that the account this address signs in to is theirs too (cloud.js, the /cloud/join routes).
  const join = /^[0-9a-f]{64}$/.test(String(get('join') || '')) ? String(get('join')) : null;
  // `way`: the button and the ad or post that brought them, kept with the link for the way back (cloud.js, wayBrought).
  const way = wayBrought(env, get('way'));
  if (get('for') === 'dashboard') return env.kiln_cloud ? { place: { ...dashboardPlace(env), ...(join ? { join } : {}), ...(way ? { way } : {}) } } : { res: html('<h1>Not found</h1>', 404) };
  const origin = String(get('origin') || '');
  const returnTo = wayBack(get('return_to'));
  const repo = String(get('repo') || '');
  if (!(await originAllowed(env, origin))) return { res: await originRefused(env, origin) };
  if (!returnTo.startsWith('/') || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return { res: html('<h1>Bad request</h1>', 400) };
  if (!(await originServesRepo(env, origin, repo))) {
    await noteSecurity(env, { kind: 'cross_account', repo, detail: 'origin_repo' });   // the security log (security-log.js)
    return { res: html('<h1>This sign-in link is for a different site</h1><p>The address in the link does not belong to the site it asks to sign you in to, so nothing happened. Sign in from the site itself.</p>', 403) };
  }
  return { place: { origin, returnTo, repo } };
}

function emailAskPage(place, { note = '', email = '' } = {}, status = 200) {
  return privatePage(html(`<h1>Get a sign-in link by email</h1>
    <p>${place.for ? 'No password to remember. If you are new to Kiln, this makes your account.' : 'Use the address the site’s owner added for you.'}</p>
    <form method="post" action="/email/login">${placeFields(place)}
      ${noteLine(note)}
      <p><label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="email" required value="${esc(email)}"${note ? ' aria-invalid="true" aria-describedby="note"' : ''}></p>
      <button class="btn" type="submit">Send the link</button>
    </form>
    ${backToSite(place)}`, status, mailLook(place)));
}

/** What went wrong, over the field it is about. */
const noteLine = (note) => (note ? `<p class="note" id="note" role="alert">${esc(note)}</p>` : '');

function emailCheckPage(place, { req, email = '', note = '', linkOnly = false }, status = 200) {
  const site = esc(siteWords(place.origin)), who = email ? `<strong>${esc(email)}</strong>` : 'the address you typed';
  return privatePage(html(`<h1>Check your email</h1>
    <p>${place.for ? `A sign-in link is on its way to ${who}.` : `If ${who} can sign in to ${site}, a link is on its way to it.`} The link works once, for 15 minutes.</p>
    ${linkOnly
      ? `<p>Open the link in the email to sign in. Sign-in links for this address were asked for ${EMAIL_LINKS_PER_DAY} times in the last day, so for now its emails come with the link and no code to type.</p>`
      : `<form method="post" action="/email/code">${placeFields(place)}<input type="hidden" name="req" value="${esc(req)}">
      ${noteLine(note)}
      <p><label for="code">Or type the code from the email</label>
      <input class="code" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required${note ? ' aria-invalid="true" aria-describedby="note"' : ''}></p>
      <button class="btn" type="submit">Sign in</button>
    </form>`}
    <p class="dim">No email after a few minutes? Look in your spam folder, and ${place.for
      ? 'check that you typed the address the way you meant to.'
      : "check that this is the address the site's owner added for you. If it is not on the site's list, no email is sent."} <a href="${esc(askAgainLink(place))}">Ask for a new link</a></p>`, status, mailLook(place)));
}

/** GET /email/login: the page that asks for an address, or says this service sends no email. */
async function emailLoginPage(url, env) {
  const { place, res } = await emailPlace(env, (k) => url.searchParams.get(k));
  if (res) return res;
  if (!customerMailOn(env)) return html(emailOff(place), 503, mailLook(place));
  return emailAskPage(place);
}

/**
 * Takes one link off a count of an address's links, for an email that did not
 * go. The key-value store takes one write a second for a key and the count was
 * written just now, so a refused write is made again a moment later, after the
 * answer. Never throws: at worst the link stays counted.
 */
async function uncountLink(env, key, ctx) {
  const less = async () => {
    const c = await env.KILN.get(key, 'json');
    if (c && c.until > Date.now() && c.n > 0) await env.KILN.put(key, JSON.stringify({ n: c.n - 1, until: c.until }), { expirationTtl: secondsLeft(c.until) });
  };
  try { await less(); }
  catch { if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(new Promise(r => setTimeout(r, 1100)).then(less).catch(() => {})); }
}

/**
 * POST /email/login {origin, return_to, repo, email}: a link and a code are
 * sent when the address is on the site's list. The page that answers is the
 * same either way, so it tells nobody who is invited. That goes for an email
 * that could not be sent too: only an address on the list has an email to
 * fail, so at a site the page says nothing of it, and the send and what
 * follows a failure happen after the answer (ctx.waitUntil), where the time
 * they take tells nobody either, and the same is read for every address before
 * it. At the dashboard, where every address is sent a link, the person is told
 * and offered the other ways in, and the email that did not go is taken off
 * the address's counts: "use a link you already have" is said only to somebody
 * who was sent one. (At a site it stays counted, or the limit would come sooner
 * for an address that is not on the list.)
 */
async function emailLoginSend(request, url, env, ctx = null) {
  const form = await request.formData().catch(() => null);
  const get = (k) => (form ? form.get(k) : null);
  const { place, res } = await emailPlace(env, get);
  if (res) return res;
  if (!customerMailOn(env)) return html(emailOff(place), 503, mailLook(place));
  const typed = String(get('email') || '').trim();
  const email = typed.toLowerCase();
  if (!mailAddress(email)) return emailAskPage(place, { note: 'That does not look like an email address. Check it and try again.', email: typed }, 400);

  // Counted for every address, on the list or not, so this limit tells nobody who is invited either.
  // The address is kept only as a scrambled copy (its SHA-256), with the count, until its window ends.
  const now = Date.now();
  const scrambled = await sha256Hex(email);
  const countKey = `ecount:${scrambled}`, dayKey = `ecountday:${scrambled}`;
  const [was, wasToday] = await Promise.all([env.KILN.get(countKey, 'json'), env.KILN.get(dayKey, 'json')]);
  const count = was && was.until > now ? was : { n: 0, until: now + EMAIL_SIGN_IN_SECONDS * 1000 };
  const today = wasToday && wasToday.until > now ? wasToday : { n: 0, until: now + 24 * 3600 * 1000 };
  const tooManyLinks = async () => {
    await noteSecurity(env, { kind: 'rate_limited', repo: place.repo, detail: 'signin_email' });   // the security log (security-log.js): never the address
    return privatePage(html(`<h1>Too many sign-in links for this address</h1>
      <p>Sign-in links for this address were asked for ${EMAIL_LINKS_PER_ADDRESS} times in the last 15 minutes, so no more are sent for now. Use a link or code you already have, or try again in 15 minutes.</p>
      ${backToSite(place)}`, 429, mailLook(place)));
  };
  if (count.n >= EMAIL_LINKS_PER_ADDRESS) return tooManyLinks();
  // Past the day's count the email carries the link and no code (see EMAIL_LINKS_PER_DAY). Like the counts,
  // this depends on the address alone, on a site's list or not, so it tells nobody who is invited.
  // Both counts are also kept in the database, where a look and a count are one step (gates.js): KV would let through any
  // number of requests that arrive together, each with a code of its own to guess at.
  const gates = [`signin:${scrambled}`, `signinday:${scrambled}`];
  const counted = async (key, most, until) => { if (!env.kiln_cloud) return true; try { return await take(env.kiln_cloud, key, { most, until, now }); } catch { return true; } };
  // Sending is also counted for the network address the request comes from (RL_MAIL, a minute at a
  // time, as the other limits are), so one machine cannot have Kiln write to address after address.
  if (env.RL_MAIL) {
    const { success } = await env.RL_MAIL.limit({ key: connectionGroup(addressOf(request)) });
    if (!success) {
      await noteSecurity(env, { kind: 'rate_limited', repo: place.repo, detail: 'signin_network' });   // the security log (security-log.js)
      return privatePage(html(`<h1>Too many sign-in links from here</h1>
        <p>Many sign-in links were asked for from this network in the last minute, so this one was not sent. Wait a minute and try again.</p>
        ${backToSite(place)}`, 429, mailLook(place)));
    }
  }
  // The same by the hour, exactly: a home, an office or a class asks for a few, a machine that writes to strangers for thousands.
  const hour = Math.floor(now / 3600e3);
  if (env.kiln_cloud && !(await counted(`mailfrom:${await connectionHash(env, addressOf(request), now)}:${hour}`, EMAIL_LINKS_PER_CONNECTION, (hour + 1) * 3600e3))) {
    await noteSecurity(env, { kind: 'rate_limited', repo: place.repo, detail: 'signin_network' });
    return privatePage(html(`<h1>Too many sign-in links from here</h1>
      <p>Many sign-in links were asked for from this network in the last hour, so this one was not sent. Try again in an hour, or sign in another way.</p>
      ${backToSite(place)}`, 429, mailLook(place)));
  }
  // Counted for the address only now: requests this service turned away for where they come from send nothing, and must
  // not use up the links of the person whose address was typed.
  if (!(await counted(gates[0], EMAIL_LINKS_PER_ADDRESS, count.until))) return tooManyLinks();
  const linkOnly = today.n >= EMAIL_LINKS_PER_DAY || !(await counted(gates[1], EMAIL_LINKS_PER_DAY, today.until));
  // An address with no account yet gets its email from a share of its own. The emails a service may send in a day are
  // numbered, and without this a flood of made-up addresses would use up the ones customers sign in with.
  if (place.for === 'dashboard' && env.kiln_cloud && !(await knownToTheDashboard(env, email))) {
    const day = Math.floor(now / DAY_MS), hourEnds = (hour + 1) * 3600e3, dayEnds = (day + 1) * DAY_MS;
    // Half of the hour's share, and of the day's, goes to whoever asks first. The other half is given out NEW_ADDRESSES_EACH
    // at a time to a connection, so a few machines that ask for as many as they may cannot take the last place from everyone else.
    const from = await connectionHash(env, addressOf(request), now);
    const share = async (key, most, until) => await counted(`newmail:${key}`, most / 2, until)
      || (await counted(`newfrom:${from}:${key}`, NEW_ADDRESSES_EACH, until) && await counted(`newmail2:${key}`, most / 2, until));
    const room = await share(`h:${hour}`, NEW_ADDRESSES_AN_HOUR, hourEnds) && await share(`d:${day}`, NEW_ADDRESSES_A_DAY, dayEnds);
    if (!room) {
      await Promise.all(gates.map(key => giveBack(env.kiln_cloud, key).catch(() => {})));   // nothing was sent
      await alertNewAddresses(env, { anHour: NEW_ADDRESSES_AN_HOUR, aDay: NEW_ADDRESSES_A_DAY, now });
      return privatePage(html(emailNotSent(place), 503, mailLook(place)));
    }
  }
  await Promise.all([
    env.KILN.put(countKey, JSON.stringify({ n: count.n + 1, until: count.until }), { expirationTtl: secondsLeft(count.until) }),
    env.KILN.put(dayKey, JSON.stringify({ n: today.n + 1, until: today.until }), { expirationTtl: secondsLeft(today.until) }),
  ]);

  const req = randomHex(32);
  const reqHash = await sha256Hex(req);
  const exp = now + EMAIL_SIGN_IN_SECONDS * 1000;
  // For the dashboard every address may sign in: a new one makes an account. At a site,
  // the owner of a site whose files Kiln keeps may too (cloud.js, keptOwnerAtSite). Both are looked up
  // for every address: a look skipped for one on the list would answer sooner and so tell who is on it.
  let person = true;
  if (!place.for) {
    const [people, owner] = await Promise.all([getPeople(env, place.repo), keptOwnerAddress(env, { email, repo: place.repo })]);
    person = people.some(p => p.email === email) || owner;
  }
  if (person) {
    const token = randomHex(32);
    const code = linkOnly ? null : sixDigits();
    const linkHash = await sha256Hex(token);
    if (!linkOnly) await env.KILN.put(`ecode:${reqHash}`, JSON.stringify({ ...place, email, code: await sha256Hex(`${req}:${code}`), link: linkHash, tries: 0, exp }), { expirationTtl: EMAIL_SIGN_IN_SECONDS });
    const send = async () => {
      await env.KILN.put(`elink:${linkHash}`, JSON.stringify({ ...place, email, req: linkOnly ? null : reqHash, exp }), { expirationTtl: EMAIL_SIGN_IN_SECONDS });
      const went = await sendMail(env, email, place.for
        ? signInLinkMail({ dashboard: true, link: `${selfOrigin(url, env)}/email/open?t=${token}&for=dashboard`, code })
        : signInLinkMail({ site: siteWords(place.origin), link: `${selfOrigin(url, env)}/email/open?t=${token}`, code }), { repo: place.repo });   // a link that fails to send names its site in the problem tally
      // The operator, once an hour (owner-alerts.js). Not for an address Cloudflare blocks: sending works then.
      if (!went.ok && went.reason !== 'address blocked') await alertSignInMail(env, { where: place.for ? 'the Kiln dashboard' : siteWords(place.origin), now });
      return went;
    };
    if (place.for) {
      const went = await send();
      if (!went.ok) {
        await Promise.all([...[countKey, dayKey].map(key => uncountLink(env, key, ctx)), ...(env.kiln_cloud ? gates.map(key => giveBack(env.kiln_cloud, key).catch(() => {})) : [])]);
        return went.reason === 'address blocked' ? emailAskPage(place, { note: ADDRESS_BLOCKED, email: typed }, 400) : privatePage(html(emailNotSent(place), 503, mailLook(place)));
      }
    }
    else if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(send().catch(e => console.warn(JSON.stringify({ evt: 'signin_mail_not_sent', detail: String(e?.message || e).slice(0, 160) }))));
    else await send();
  } else if (!linkOnly) {
    await env.KILN.put(`ecode:${reqHash}`, JSON.stringify({ ...place, code: null, link: null, tries: 0, exp }), { expirationTtl: EMAIL_SIGN_IN_SECONDS });
  }
  return emailCheckPage(place, { req, email: typed, linkOnly });
}

/**
 * GET /email/open?t=: the page the emailed link opens. It only shows a Sign
 * in button: programs that check the links in mail open them too, and must
 * not use the link up.
 */
async function emailOpenPage(url, env) {
  const token = url.searchParams.get('t') || '';
  const rec = /^[a-f0-9]{64}$/.test(token) ? await env.KILN.get(`elink:${await sha256Hex(token)}`, 'json') : null;
  // A link that confirms an address (address.js) signs nobody in: its page has one Confirm button. The record
  // says which kind a link is.
  if (rec ? rec.for === 'address' : url.searchParams.get('for') === 'address') {
    return privatePage(addressLinkOpen(env, rec) ? html(addressPages.ask(rec, token), 200, mailLook(dashboardPlace(env))) : html(addressPages.gone(dashboardPlace(env).dash), 410, mailLook(dashboardPlace(env))));
  }
  // `for` in the address only picks the words of the page for a link that no longer works.
  if (!rec || !(rec.exp > Date.now())) {
    const dash = url.searchParams.get('for') === 'dashboard' ? dashboardPlace(env) : null;
    return privatePage(html(linkGone(dash), 410, mailLook(dash)));
  }
  const page = privatePage(html(`<h1>${rec.for ? 'Sign in to your Kiln dashboard' : `Sign in to ${esc(siteWords(rec.origin))}`}</h1>
    <p>This link signs in <strong>${esc(rec.email)}</strong>.</p>
    <form method="post" action="/email/open"><input type="hidden" name="t" value="${esc(token)}">${rec.for ? placeFields(rec) : ''}
      <button class="btn" type="submit">Sign in</button>
    </form>`, 200, mailLook(rec)));
  // The site is told that this service sent the person (its address, never the link): it then takes the sign-in
  // without asking again, also in a browser that did not ask for the email (src/kiln.js keep).
  page.headers.set('Referrer-Policy', 'origin');
  return page;
}

/** POST /email/open {t}: the link's sign-in. The link is used up first, whatever follows. */
async function emailOpenFinish(request, env) {
  const form = await request.formData().catch(() => null);
  const token = String((form && form.get('t')) || '');
  const kind = form && form.get('for'), dash = kind === 'address' || kind === 'dashboard' ? dashboardPlace(env) : null;
  const gone = () => privatePage(html(kind === 'address' ? addressPages.gone(dash.dash) : linkGone(dash), 410, mailLook(dash)));
  if (!/^[a-f0-9]{64}$/.test(token)) return gone();
  const key = `elink:${await sha256Hex(token)}`;
  const rec = await env.KILN.get(key, 'json');
  if (!rec) return gone();
  if (rec.for === 'address') return addressOpenFinish(env, key, rec);   // confirms an address; signs nobody in
  await env.KILN.delete(key);
  if (rec.req) await env.KILN.delete(`ecode:${rec.req}`);   // the code in the same email goes with it
  if (!(rec.exp > Date.now())) return gone();
  return emailSignedIn(env, rec);
}

/**
 * POST /email/open for a link that confirms an address (address.js). Nobody is signed in and nothing is set in
 * the browser: the answer is a page that says what happened. Any answer uses the link up, except the database's
 * trouble of the moment, after which the same link still works.
 */
async function addressOpenFinish(env, key, rec) {
  const dash = dashboardPlace(env).dash;
  const out = await confirmAddress(env, rec);
  if (out !== 'try_again') await env.KILN.delete(key);
  if (out === 'confirmed') return privatePage(html(addressPages.done(rec, dash), 200, mailLook(dashboardPlace(env))));
  if (out === 'not_newest') return privatePage(html(addressPages.notNewest(dash), 409, mailLook(dashboardPlace(env))));
  if (out === 'try_again') return privatePage(html(addressPages.tryAgain(), 503, mailLook(dashboardPlace(env))));
  return privatePage(html(addressPages.gone(dash), 410, mailLook(dashboardPlace(env))));
}

/** Where a sign-in by email ends once the address is known to be the person's: the dashboard's, or the site's. */
function emailSignedIn(env, rec) {
  // A record that confirms an address is never a sign-in, however it got here.
  if (rec.for === 'address') return privatePage(html(addressPages.gone(dashboardPlace(env).dash), 410, mailLook(dashboardPlace(env))));
  if (rec.for === 'dashboard') return emailDashboardSignIn(env, { email: rec.email, exp: rec.exp, join: rec.join || null, way: rec.way || '' }, { page: html });
  return signInAtSite(env, { origin: rec.origin, returnTo: rec.returnTo, repo: rec.repo }, { email: rec.email });
}

/**
 * POST /email/code {req, code, origin, return_to, repo}: the code's sign-in,
 * from the window that asked (`req` is its id, which no email carries). Five
 * wrong tries and the code is void. The link in the same email still works:
 * it cannot be guessed and only the inbox has it, and voiding it would let
 * whoever asked for the email cancel it for the person it went to.
 */
/**
 * Which try at a window's code this is, 1 and up; more than EMAIL_CODE_TRIES means none is left. In the database the
 * count and the look are one statement (gates.js). KV cannot do that: it goes on answering an old count, and a
 * thousand guesses sent at once would each be the first. A service somebody runs without a database has the limiter
 * instead, which counts five a minute for the window. A database that cannot count lets nobody try: the link in the
 * same email still signs in.
 */
async function codeTry(env, key, rec) {
  const gate = `code:${key.slice(-64)}`, none = EMAIL_CODE_TRIES + 1;
  if (env.kiln_cloud) {
    try {
      if (!(await take(env.kiln_cloud, gate, { most: EMAIL_CODE_TRIES, until: rec.exp }))) return none;
      const row = await env.kiln_cloud.prepare('SELECT n FROM gates WHERE key = ?').bind(gate).first();
      return Number(row?.n) || none;
    } catch { return none; }
  }
  if (env.RL_MAIL && !(await env.RL_MAIL.limit({ key: gate })).success) return none;
  return (Number(rec.tries) || 0) + 1;
}

async function emailCodeFinish(request, env) {
  const form = await request.formData().catch(() => null);
  const get = (k) => (form ? form.get(k) : null);
  const { place, res } = await emailPlace(env, get);
  if (res) return res;
  const req = String(get('req') || '');
  const code = String(get('code') || '').replace(/\s+/g, '');
  if (!/^[a-f0-9]{64}$/.test(req)) return privatePage(html(codeGone(place), 410, mailLook(place)));
  const key = `ecode:${await sha256Hex(req)}`;
  const rec = await env.KILN.get(key, 'json');
  // A window's code is for the site and the page it was asked for at, and no other.
  if (!rec || !(rec.exp > Date.now()) || rec.for !== place.for || rec.origin !== place.origin || rec.repo !== place.repo || rec.returnTo !== place.returnTo) {
    return privatePage(html(codeGone(place), 410, mailLook(place)));
  }
  // The try is counted before it is judged, in one step, so that guesses sent side by side cannot all be the first.
  const nth = await codeTry(env, key, rec);
  const right = nth > 0 && nth <= EMAIL_CODE_TRIES && !!rec.code && /^\d{6}$/.test(code) && (await sha256Hex(`${req}:${code}`)) === rec.code;
  if (!right) {
    // The count first (or the end of the code, at the last try), before anything else is waited for: the
    // security log is a database write that can take seconds, and a guess sent meanwhile must find the count.
    const tries = Math.max((Number(rec.tries) || 0) + 1, nth);
    // (KV takes one write a second for a key. One it does not take is no loss where the database or the limiter holds the count.)
    try {
      if (tries >= EMAIL_CODE_TRIES) await env.KILN.delete(key);
      else await env.KILN.put(key, JSON.stringify({ ...rec, tries }), { expirationTtl: secondsLeft(rec.exp) });
    } catch (e) { if (!env.kiln_cloud && !env.RL_MAIL) throw e; }
    // The security log (security-log.js): a code typed wrong, for the site it was asked at; never the code or the address.
    await noteSecurity(env, { kind: 'wrong_code', repo: place.repo });
    if (tries >= EMAIL_CODE_TRIES) {
      await noteSecurity(env, { kind: 'rate_limited', repo: place.repo, detail: 'code_tries' });
      return privatePage(html(`<h1>This code no longer works</h1>
        <p>The code was typed wrong ${EMAIL_CODE_TRIES} times, so it no longer works. The link in the same email still does, until its 15 minutes are over.</p>
        <p><a class="btn" href="${esc(askAgainLink(place))}">Ask for a new link</a></p>`, 403, mailLook(place)));
    }
    const left = EMAIL_CODE_TRIES - tries;
    return emailCheckPage(place, { req, note: `That code is not right. You can try ${left} more ${left === 1 ? 'time' : 'times'}.` }, 400);
  }
  await env.KILN.delete(key);
  if (rec.link) await env.KILN.delete(`elink:${rec.link}`);
  return emailSignedIn(env, rec);
}

/**
 * The repo that authoritatively owns a member-facing origin. Cloud sites map
 * origin→repo in D1; the canonical instance's static sites are listed here.
 * Returns null when unknown (single-tenant self-host worker — no cross-tenant risk).
 */
/** Is this one of the addresses the operator wrote down for this service, by hand? */
const listedByHand = (env, origin) => String(env.ALLOWED_ORIGINS || '').split(',').some(s => s.trim() === origin);

async function repoForOrigin(env, origin) {
  if (STATIC_SITES[origin]) return STATIC_SITES[origin];   // before any row: anyone may type an address for a trial site
  if (env.kiln_cloud) {
    try {
      const row = await cloudSiteForOrigin(env, origin);
      if (row) return row.repo;
    } catch { /* D1 unreachable — fall through */ }
  }
  return null;
}

/**
 * True when two addresses are one site: the very same address, or the two
 * addresses of one site Kiln hosts (its temporary address and, once live, its
 * own domain). A members sign-in made at one of them belongs to the site at
 * the other too, as editing already does (cloudSiteForOrigin). Two addresses
 * that are not both known as the same site right now are never the same.
 */
async function sameSiteAddress(env, a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (!env.kiln_cloud) return false;
  try {
    const [x, y] = await Promise.all([cloudSiteForOrigin(env, a), cloudSiteForOrigin(env, b)]);
    return !!(x && y && x.repo && String(x.repo).toLowerCase() === String(y.repo).toLowerCase());
  } catch { return false; }
}

async function googleClaim(request, env) {
  const { code, origin, session } = await request.json().catch(() => ({}));
  if (!/^[a-f0-9]{32}$/.test(code || '')) return json({ error: 'bad code' }, 400);
  const data = await env.KILN.get(`gcode:${code}`, 'json');
  if (!data) return json({ error: 'expired' }, 404);
  await env.KILN.delete(`gcode:${code}`);   // single use, regardless of outcome
  // PRIMARY cross-tenant guard: the site redeeming this code must be the same
  // origin it was minted for. A member of site A signs in and gets a code bound
  // to A; only A can redeem it. This is what stops a member of one site minting
  // a code and POSTing it to a DIFFERENT site's redeem endpoint to be issued
  // that site's member cookie. It does NOT depend on knowing origin→repo, so it
  // protects self-host and static-allowlisted origins too. All codes minted by
  // googleCallback carry `origin`; a code without one is rejected rather than
  // trusted.
  // A site Kiln hosts answers at two addresses, its temporary one and, once
  // live, its own domain: both are that one site (sameSiteAddress).
  if (!data.origin || !origin || !(await sameSiteAddress(env, origin, data.origin))) {
    return json({ error: 'sign-in not valid for this site' }, 403);
  }
  // SECONDARY (defense in depth): the code's origin must map to the code's repo
  // where that mapping is known (Cloud/static).
  if (data.repo) {
    // "The same repo" is the same repository, not the same spelling: a site
    // whose config still has the name from before a rename or a transfer is
    // the repository the origin belongs to, by its id (KLR-08).
    const authRepo = await repoForOrigin(env, data.origin);
    if (authRepo && authRepo !== data.repo && !(await sameRepository(env, authRepo, data.repo))) {
      return json({ error: 'sign-in not valid for this site' }, 403);
    }
  }
  // The rows above are what people typed. The gate that asks says only its address, and lets in whoever gets a yes here,
  // so the site itself has to be the one of that repository: otherwise somebody who typed a customer's other address
  // for a trial site of their own could walk into that customer's members pages (whose-address.js).
  if (!(await siteAnswersFor(env, origin, data.repo, (a, b) => sameRepository(env, a, b)))) return json({ error: 'sign-in not valid for this site' }, 403);
  // A site whose gate re-checks the list asks for a session id to put in its
  // cookie. The cookie itself is signed by the site and cannot be taken back;
  // this record can, and the gate asks about it (memberCheck).
  let sid;
  if (session && data.repo && (data.email || data.pass)) {
    sid = crypto.randomUUID().replaceAll('-', '');
    const days = Number(data.days) === 0 ? 0 : Math.min(Math.max(Number(data.days) || 30, 1), 360);
    // Filed under the name the repository's things are under, with the id of
    // that repository: each check asks whether the name still answers as it.
    const { home } = await shelf(env, data.repo);
    const rid = await idOnRecord(env, home);
    await env.KILN.put(`msess:${sid}`, JSON.stringify({ repo: home, email: data.email || null, origin: data.origin, ...(data.pass && { pass: data.pass, ...(data.os && { os: data.os }) }), ...(rid !== null && { rid }) }),
      { metadata: await sessionMark(home, data.email), ...(days && { expirationTtl: days * 24 * 3600 }) });
  }
  return json({ ok: true, name: data.name, days: data.days, ...(sid ? { sid } : {}) });
}

/**
 * POST /members/check {sid, origin} → { ok }. Asked by a site's members gate
 * (templates/functions/members/_middleware.js) every few minutes for each
 * signed-in member: is this sign-in still good? It is while its record exists,
 * belongs to the asking site, and the person is still a member on the list.
 * The id is 128 random bits and says nothing by itself, so there is no other
 * credential. Called server to server, hence no CORS and no per-IP limit (every
 * site's gate would share one address).
 */
async function memberCheck(request, env) {
  const { sid, origin } = await request.json().catch(() => ({}));
  if (!/^[a-f0-9]{32}$/.test(sid || '')) return json({ error: 'bad session' }, 400);
  const sess = await env.KILN.get(`msess:${sid}`, 'json');
  if (!sess || !origin || !(await sameSiteAddress(env, origin, sess.origin))) return json({ ok: false });
  // The list that is about to be read is found by the sign-in's name. If that
  // name now answers as another repository than the one the sign-in was made
  // for, it is not read: the sign-in is no longer good.
  if (!(await stillItsRepo(env, `msess:${sid}`, sess))) return json({ ok: false });
  // A Cloud site whose plan has ended keeps no members area running either.
  if (await repoPlanEnded(env, sess.repo)) return json({ ok: false });
  // The owner, let in with the sign-in they edit the site with (memberPass): asked what the pass itself asked. When that
  // cannot be told now, neither is a no: the gate keeps to its last yes for an hour at most.
  if (sess.pass === 'owner') {
    const stands = OWNER_SESSION_RE.test(sess.os || '') && await ownerStands(env, sess.os, sess.repo);
    return stands === null ? json({ error: 'could not be checked just now' }, 503) : json({ ok: stands });
  }
  const listed = (await getPeople(env, sess.repo)).some(p => p.email === sess.email && (sess.pass === 'editor' ? readsMembers(p) : p.role === 'member'));
  return json({ ok: listed });
}

/** Do these pages take in the whole folder members/? A pass opens all of it, so one page in it is not enough. */
const allMembersPages = (paths) => pathInScope('members/', paths);
/** May this person on a site's list open its members pages to edit them: an editor whose pages take in that folder. */
const readsMembers = (p) => p.role === 'editor' && allMembersPages(p.paths);

/**
 * May the owner whose session this is still change `repo`? For a site we keep: does it still belong to their account
 * (keptStands). For a repository of their own: does GitHub say they can push to it, with the session's own token, renewed
 * when it has run out. true or false, or null when that could not be asked. One question to GitHub, so it is for the
 * gate's look every few minutes (memberCheck) and not for a page view.
 */
async function ownerStands(env, id, repo) {
  const sess = await env.KILN.get(`osess:${id}`, 'json');
  if (!isOwnerRecord(sess) || ownerSessionEnds(sess) < Date.now()) return false;
  if (isKeptSession(sess)) return (await keptRepoIs(env, sess, repo)) ? keptStands(env, sess) : false;
  if (!(await ownerRepoMatches(env, sess, repo))) return false;
  const fresh = await freshOwnerSession(env, id, sess);
  if (fresh.refuse) return fresh.refuse.status === 503 ? null : false;
  try {
    const said = await pushAnswer(env, repo, fresh.sess.token);
    return said.answer === 'yes' ? true : said.answer === 'failed' && githubSilent({ status: said.status, headers: said.headers }) ? null : false;
  } catch { return null; }
}

/**
 * POST /members/pass {repo} → { ok, code }. The people who edit a site have to open its members pages to edit them, and
 * the gate knows members only. So the site's sign-in page for members asks here, with the sign-in the browser already
 * holds for the editor: the owner's (a session kept here, never a bare GitHub token), or an invited editor's whose
 * pages take in the whole of members/. The answer is the same one-time code a member gets (signInAtSite), for the address the
 * browser says it is at and no other, and only when that address is known to be this repository's site: an address
 * this service cannot place gets none. What it opens lasts a day at most and is asked about every few minutes like a
 * member's (memberCheck): it ends when the owner signs out or may no longer change the site, and when the editor is
 * removed or kept to other pages.
 */
async function memberPass(request, env) {
  const { repo } = await request.json().catch(() => ({}));
  const origin = request.headers.get('Origin') || '';
  const no = () => json({ error: 'not signed in to this site', code: 'no_pass' }, 403);
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^https:\/\/[^/\s]+$/.test(origin)) return no();
  if (!(await repoForOrigin(env, origin)) || !(await originServesRepo(env, origin, repo))) return no();
  const actor = await authActor(request, env, repo);
  if (!actor || await repoPlanEnded(env, repo)) return no();
  const os = actor.admin ? request.headers.get('X-Kiln-Session') : null;
  if (actor.admin ? !(owners.get(request) && OWNER_SESSION_RE.test(os || '')) : !actor.email) return no();
  if (!actor.admin && !allMembersPages(actor.paths)) return json({ error: 'this sign-in is for other pages of the site', code: 'other_pages' }, 403);   // said to that editor alone, so the page can tell them why
  const code = crypto.randomUUID().replaceAll('-', '');
  await env.KILN.put(`gcode:${code}`, JSON.stringify({ name: actor.name, days: 1, repo, origin, email: actor.admin ? null : actor.email, pass: actor.admin ? 'owner' : 'editor', ...(os && { os }) }), { expirationTtl: 300 });
  return json({ ok: true, code });
}

/** End every member sign-in one person holds on one repo's site. */
const purgeMemberSessions = (env, repo, addr) => clearSessions(env, 'msess:', repo, addr);

// ─── API tokens (headless scoped access — Phase 0 of the REST API) ──────────
// atok:<sha256hex(secret)> → { id, repo, name, paths, keys, kind?, readonly, created, exp }
// An API token is a headless, scoped editor session: the owner mints a 64-hex
// secret and hands it to a script/agent; every call rides the App installation
// token but inherits the same guards as an invited editor (path scope,
// sensitive-path denylist, sanitize-guard, section keys). Only the secret's
// SHA-256 is stored — a KV dump can't be replayed as bearer tokens.
//
// A token has a kind, which says what becomes of an edit made with it:
//   read      nothing: it only reads
//   suggest   it waits for the owner, as a suggestion (assistantSuggests)
//   publish   it is on the live site at once
// A new one suggests unless its maker says otherwise. One made before kinds has
// none and does what it always did.
const TOKEN_KINDS = ['read', 'suggest', 'publish'];

/** A token's kind. A kind this service does not know (a newer one wrote it) only reads. */
function tokenKind(tok) {
  if (tok.kind === undefined) return tok.readonly ? 'read' : 'publish';
  return TOKEN_KINDS.includes(tok.kind) ? tok.kind : 'read';
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// As many as one site has at a time. Each is a way into the site that its owner has to keep in mind.
const TOKENS_MAX = 20;

/**
 * Make a token for a repository: the one piece of code behind POST
 * /admin/api-tokens and the dashboard's POST /cloud/sites/tokens. The caller
 * has already decided that the asker may. Answers { ok, token, record }, or a
 * refusal with its code.
 */
async function makeToken(env, repo, { name, paths, keys, kind: asked, readonly, days } = {}) {
  const label = String(name || '').trim().slice(0, 60);
  if (!label) return json({ error: 'missing name', code: 'no_name' }, 400);
  if (asked !== undefined && !TOKEN_KINDS.includes(asked)) {
    return json({ error: 'The kind of a token is read (it only reads), suggest (its edits wait for the site’s owner) or publish (its edits go live at once).', code: 'bad_kind' }, 400);
  }
  if (readonly && asked !== undefined && asked !== 'read') {
    return json({ error: `A token cannot be read-only and have the kind ${asked}. Leave readonly out, or ask for the kind read.`, code: 'bad_kind' }, 400);
  }
  const kind = asked || (readonly ? 'read' : 'suggest');
  // The name stands in front of the owner beside each suggestion, and in the
  // site's history once one is approved: it is an assistant's, not a person's address.
  if (kind === 'suggest' && /[^\s@]@[^\s@]+\.[^\s@]/.test(label)) {
    return json({ error: 'Name the token after what it does, not with an email address. The name is shown beside everything it suggests and is saved in the site’s history.', code: 'bad_name' }, 400);
  }
  if ((await tokensOf(env, repo)).length >= TOKENS_MAX) {
    return json({ error: `This site has ${TOKENS_MAX} API tokens, and that is as many as it can have at once. Nothing was made. Revoke one that is not used any more, then try again.`, code: 'too_many' }, 409);
  }
  const d = Math.min(Math.max(Number(days) || 0, 0), 3650);   // 0 / absent = never expires
  const secret = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const record = {
    id: crypto.randomUUID().replaceAll('-', '').slice(0, 8),
    // The name the repository's things are filed under: not always the one
    // this site's config has (a renamed repository).
    repo: (await shelf(env, repo)).home,
    name: label,
    paths: normalizePaths(paths),
    keys: normalizePaths(keys).filter(k => k !== '').slice(0, 50),
    kind,
    // What a service from before kinds goes by. Should this one be put back to
    // that version, a token that suggests only reads there; it never publishes.
    readonly: kind !== 'publish',
    created: Date.now(),
    exp: d ? Date.now() + d * 24 * 3600 * 1000 : null,
  };
  // And the id of the repository that name's things belong to: every use
  // checks that the name still answers as that repository.
  const rid = await idOnRecord(env, record.repo);
  if (rid !== null) record.rid = rid;
  await env.KILN.put(`atok:${await sha256Hex(secret)}`, JSON.stringify(record),
    { metadata: { repo: record.repo }, ...(d ? { expirationTtl: d * 24 * 3600 } : {}) });
  // The secret appears in this response ONCE and is never recoverable again.
  return json({ ok: true, token: secret, record });
}

/**
 * A repository's tokens, newest first, as { key, record }: where each is
 * stored, which is for this file only, and what it is, with the kind an old
 * one has without saying so. Keys are hashes, so every token of every site is
 * listed; the repository noted beside a key saves reading the other sites'.
 * One without that note (made before it) is read.
 */
async function tokensOf(env, repo) {
  const mine = new Set([repo, ...(await shelf(env, repo)).names]);
  const found = [];
  let cursor;
  do {
    const page = await env.KILN.list({ prefix: 'atok:', cursor });
    for (const k of page.keys) {
      if (k.metadata?.repo && !mine.has(k.metadata.repo)) continue;
      const v = await env.KILN.get(k.name, 'json');
      if (!v || !mine.has(v.repo) || (v.exp && v.exp < Date.now())) continue;
      found.push({ key: k.name, record: { ...v, kind: tokenKind(v) } });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return found.sort((a, b) => (b.record.created || 0) - (a.record.created || 0));
}

const listTokens = async (env, repo) => (await tokensOf(env, repo)).map(t => t.record);

/** Take a repository's token back by its id. False when the repository has no such token. */
async function endToken(env, repo, id) {
  const token = (await tokensOf(env, repo)).find(t => t.record.id === id);
  if (token) await env.KILN.delete(token.key);
  return !!token;
}

async function apiTokenCreate(request, env) {
  const { repo, ...asked } = await request.json().catch(() => ({}));
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  return makeToken(env, repo, asked);
}

async function apiTokenList(request, env, url) {
  const repo = url.searchParams.get('repo') || '';
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  return json({ tokens: await listTokens(env, repo) });
}

async function apiTokenRevoke(request, env) {
  const { repo, id } = await request.json().catch(() => ({}));
  if (!(await requirePush(request, repo, env))) return forbidden(request, env, repo);
  if (!/^[a-f0-9]{8}$/.test(id || '')) return json({ error: 'bad id' }, 400);
  return await endToken(env, repo, id) ? json({ ok: true }) : json({ error: 'not found' }, 404);
}

/**
 * Resolve the API bearer secret to its stored token record, or null. null
 * also for a good token whose repository's name now answers as another
 * repository: everything a token does goes to GitHub by that name, so
 * nothing is done with it (tokenRefused says why).
 */
async function apiTokenAuth(request, env) {
  const secret = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[a-f0-9]{64}$/.test(secret)) return null;
  const key = `atok:${await sha256Hex(secret)}`;
  const tok = await env.KILN.get(key, 'json');
  // Trust the stored expiry, not only KV's TTL.
  if (!tok || (tok.exp && tok.exp < Date.now())) return null;
  if (!(await stillItsRepo(env, key, tok))) { tokenRefusal.set(request, TOKEN_REPO_CHANGED); return null; }
  if (await repoPlanEnded(env, tok.repo)) { tokenRefusal.set(request, TOKEN_PLAN_ENDED); return null; }
  return tok;
}

// Why apiTokenAuth said no, when the token itself is good.
const tokenRefusal = new WeakMap();
const TOKEN_REPO_CHANGED = { code: 'repo_changed', error: 'This token was made for a different repository than the one that now answers to its name, so nothing was read or changed: the site owner corrects repo in kiln-config.js if the repository was renamed or moved, or makes a new token if it was deleted and made again.' };
const TOKEN_PLAN_ENDED = { code: 'plan_ended', error: "This site's Kiln plan has ended, so its API tokens stop working with it. Nothing was read or changed. They work again, as they were, once the plan is renewed in the Kiln dashboard." };

/** The answer to an API request that apiTokenAuth turned down. */
function tokenRefused(request) {
  const why = tokenRefusal.get(request);
  return why ? json({ error: why.error, code: why.code }, 403) : json({ error: 'unauthorized' }, 401);
}

// Section-key scope (keyInScope: exact or prefix, the editor's own rule) lives
// in section-scope.js, with the check that holds a section-limited editor's
// saves to their parts of a page (sectionWriteRefusal below).

/**
 * Would this write take a section-limited editor outside their parts? null
 * when it may go ahead: no section limit, an upload, or an HTML page whose
 * file changes only inside their parts (checkSectionWrite). A new page, a
 * stylesheet or any other file is outside every part. `oldB64`/`newB64` are
 * the page's current file on the branch and the one being saved. Callers
 * leave out kiln scratch branches (drafts, suggestion previews): nothing on
 * one goes live without passing this check again on the way.
 */
function sectionWriteRefusal(who, path, { isNew, oldB64, newB64 }) {
  if (!hasSectionLimit(who.keys)) return null;
  if (isHtmlPath(path)) {
    if (isNew) return SECTION_REFUSALS.newPage;
    const before = strictUtf8FromB64(oldB64), after = strictUtf8FromB64(newB64);
    if (before === null || after === null) return SECTION_REFUSALS.unreadable;
    return checkSectionWrite(before, after, who.keys);
  }
  const kind = editorFileKind(path);
  if (isUploadKind(kind)) return null;
  return kind === 'css' ? SECTION_REFUSALS.theme : SECTION_REFUSALS.otherFile;
}
function sectionRefused(r, path) {
  return json({ error: r.error, code: r.code, ...(r.part ? { part: r.part } : {}), ...(path ? { path } : {}) }, 403);
}

/** Filter a recursive git tree listing down to the HTML pages a token may see. */
function apiPageFilter(tree, paths) {
  const pages = [];
  for (const e of tree || []) {
    if (!e || e.type !== 'blob' || typeof e.path !== 'string') continue;
    if (!isHtmlPath(e.path)) continue;
    if (e.path.startsWith('_templates/')) continue;
    if (isSensitivePath(e.path) || !pathInScope(e.path, paths)) continue;
    pages.push(e.path);
    if (pages.length >= 500) break;
  }
  return pages;
}

/** A page's fields as {key: {value, kind, rev}}, limited to the token's section keys. rev: field-words.js. */
function apiFieldsFor(raw, keys) {
  const { fields } = indexHtml(raw);
  const values = readValues(raw);
  const out = {};
  for (const [key, f] of fields) {
    if (!keyInScope(key, keys)) continue;
    out[key] = { value: values[key], kind: f.kind, rev: revOf(raw, f) };
  }
  return out;
}

/**
 * Map the API's `path` (URL-ish or a repo file path) to the candidate repo
 * files the token may touch: '/' → index.html, '/about/' → about/index.html,
 * '/about' → about.html then about/index.html (engine.pageFileCandidates).
 * Sensitive / out-of-scope candidates are dropped. {error: 400} = not an HTML
 * page path; {error: 403} = nothing left in this token's scope.
 */
function apiPageCandidates(path, paths) {
  let candidates;
  try { candidates = pageFileCandidates(String(path || '/')); } catch { return { error: 400 }; }
  if (!candidates.every(isHtmlPath)) return { error: 400 };
  const ok = candidates.filter(c => !isSensitivePath(c) && pathInScope(c, paths));
  return ok.length ? { candidates: ok } : { error: 403 };
}

/**
 * Validate a PATCH /api/v1/edits batch before it touches GitHub. Shape checks
 * plus the per-fragment content guard; the engine's attrNameAllowed stays the
 * authority on WHICH attributes may be written (disallowed ones come back in
 * `skipped`) — this only rejects values that aren't even attribute-shaped.
 * Returns {status, error, detail?} to short-circuit, or null when acceptable.
 */
function validateApiEdits(edits, keys, judge = (e) => checkFragment(String(e.html))) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 500) return { status: 400, error: 'bad edits' };
  for (const e of edits) {
    if (!e || typeof e.key !== 'string' || !e.key) return { status: 400, error: 'every edit needs a key' };
    if (!keyInScope(e.key, keys)) return { status: 403, error: "key outside this token's scope", detail: e.key };
    const hasHtml = e.html !== undefined, hasAttr = e.attr !== undefined;
    if (hasHtml === hasAttr) return { status: 400, error: 'each edit is {key,html} or {key,attr,value}', detail: e.key };
    // Said, not passed over: a script that sends an empty rev believes it is being careful.
    if (e.rev !== undefined && !isRev(e.rev)) return { status: 400, error: 'rev is sent back exactly as it came with the field, or left out', detail: e.key };
    if (hasAttr) {
      if (!/^[a-z][a-z-]*$/i.test(String(e.attr)) || e.value === undefined) {
        return { status: 400, error: 'bad attr edit', detail: e.key };
      }
    } else {
      const bad = judge(e);
      if (bad) return { status: 422, error: 'edit contains disallowed markup', detail: bad };
    }
  }
  return null;
}

async function apiPages(request, env, url) {
  const tok = await apiTokenAuth(request, env);
  if (!tok) return tokenRefused(request);
  await noteFeature(env, { feature: 'api', repo: tok.repo });   // feature use (feature-use.js)
  const itok = await installationToken(env, tok.repo);
  if (!itok) return json({ error: 'app not installed on repo', repo: tok.repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
  let ref = url.searchParams.get('ref') || '';
  if (ref && !/^[\w./-]{1,100}$/.test(ref)) return json({ error: 'bad ref' }, 400);
  try {
    if (!ref) {
      const repoRes = await fetch(`${GH}/repos/${tok.repo}`, { headers: h });
      if (!repoRes.ok) return json({ error: 'could not read repo' }, 502);
      ref = (await repoRes.json()).default_branch || 'main';
    }
    const treeRes = await fetch(`${GH}/repos/${tok.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { headers: h });
    if (treeRes.status === 404) return json({ error: 'ref not found' }, 404);
    if (!treeRes.ok) return json({ error: 'could not list pages' }, 502);
    const tree = await treeRes.json();
    const out = { pages: apiPageFilter(tree.tree, tok.paths), token: { name: tok.name, kind: tokenKind(tok) } };   // so an assistant can say beforehand what will become of its edits
    if (tree.truncated) out.truncated = true;   // repo too big for one listing — pages is partial
    return json(out);
  } catch {
    return json({ error: 'could not list pages' }, 502);
  }
}

async function apiFields(request, env, url) {
  const tok = await apiTokenAuth(request, env);
  if (!tok) return tokenRefused(request);
  const resolved = apiPageCandidates(url.searchParams.get('path'), tok.paths);
  if (resolved.error === 400) return json({ error: 'not an HTML page path' }, 400);
  if (resolved.error) return json({ error: "outside this token's path scope" }, 403);
  await noteFeature(env, { feature: 'api', repo: tok.repo });   // feature use (feature-use.js)
  const itok = await installationToken(env, tok.repo);
  if (!itok) return json({ error: 'app not installed on repo', repo: tok.repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
  for (const candidate of resolved.candidates) {
    let res;
    try { res = await fetch(`${GH}/repos/${tok.repo}/contents/${encodeURIComponent(candidate)}`, { headers: h }); }
    catch { return json({ error: 'could not read page' }, 502); }
    if (res.status === 404) continue;
    if (!res.ok) return json({ error: 'could not read page' }, 502);
    let cur;
    try { cur = await withContent(h, tok.repo, await res.json()); }
    catch { return json({ error: 'could not read page' }, 502); }
    return json({ path: candidate, fields: apiFieldsFor(utf8FromB64(cur.content), tok.keys) });
  }
  return json({ error: 'page not found' }, 404);
}

async function apiEdits(request, env) {
  const tok = await apiTokenAuth(request, env);
  if (!tok) return tokenRefused(request);
  const kind = tokenKind(tok);
  if (kind === 'read') return json({ error: 'read-only token' }, 403);
  const { path, edits, message } = await request.json().catch(() => ({}));
  const resolved = apiPageCandidates(path, tok.paths);
  if (resolved.error === 400) return json({ error: 'not an HTML page path' }, 400);
  if (resolved.error) return json({ error: "outside this token's path scope" }, 403);
  const invalid = validateApiEdits(edits, tok.keys);
  if (invalid) return json({ error: invalid.error, ...(invalid.detail !== undefined && { detail: invalid.detail }) }, invalid.status);
  await noteFeature(env, { feature: 'api', repo: tok.repo });   // feature use (feature-use.js)
  const itok = await installationToken(env, tok.repo);
  if (!itok) return json({ error: 'app not installed on repo', repo: tok.repo }, 503);
  const h = { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA, 'Content-Type': 'application/json' };

  const readPage = async (p) => {
    const res = await fetch(`${GH}/repos/${tok.repo}/contents/${encodeURIComponent(p)}`, { headers: h });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`read ${res.status}`);
    return withContent(h, tok.repo, await res.json());
  };

  try {
    // Resolve to the first candidate that exists, then fetch → apply → guard →
    // PUT, with ONE refetch-and-retry on a sha conflict (same merge model as the
    // editor's editFile: edits re-locate fields by key against the fresh source,
    // so concurrent edits to different fields merge cleanly).
    let filePath = null, cur = null;
    for (const candidate of resolved.candidates) {
      cur = await readPage(candidate);
      if (cur) { filePath = candidate; break; }
    }
    if (!filePath) return json({ error: 'page not found' }, 404);

    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) {
        cur = await readPage(filePath);
        if (!cur) return json({ error: 'page not found' }, 404);
      }
      let source = utf8FromB64(cur.content);
      // Asked of the very text the write is built on, so also of a page that changed between two tries.
      let changed = changedUnderRev(source, edits);
      if (changed.length && !attempt) {
        // For a moment after a commit GitHub can still answer with the file from before it. A script that has just
        // published, and edits on with the revs it was given, must not hear that somebody else was there.
        await new Promise(r => setTimeout(r, STALE_WAIT_MS));
        const again = await readPage(filePath);
        if (again) { cur = again; source = utf8FromB64(cur.content); changed = changedUnderRev(source, edits); }
      }
      if (changed.length) {
        return json({ error: `Words on the page changed after they were read, so nothing of this request was written: ${[...new Set(changed.map(c => c.key))].join(', ')}. Look at what they say now, and send the edit again with the new rev if it should still replace them.`,
          code: 'changed', changed }, 409);
      }
      const { html, applied, skipped } = applyEdits(source, edits);
      if (!applied.length) return json({ error: 'no edits could be applied', skipped }, 422);
      if (html === source) return json({ ok: true, unchanged: true, commit: null, applied, skipped });
      // Same server-side content guard as editor writes: the new document may
      // introduce nothing executable that isn't already committed. Fails closed.
      const bad = checkDocumentWrite(source, html);
      if (bad) return json({ error: 'blocked: edits cannot add scripts or executable markup', detail: bad }, 422);
      if (kind !== 'publish') return await assistantSuggests(env, tok, { page: filePath, source, edits, applied, skipped, message });
      const put = await fetch(`${GH}/repos/${tok.repo}/contents/${encodeURIComponent(filePath)}`, {
        method: 'PUT', headers: h,
        body: JSON.stringify({
          message: (typeof message === 'string' && message.trim()) ? message : `Kiln API: update ${filePath}`,
          content: b64FromUtf8(html), sha: cur.sha,
          author: { name: `${tok.name} (via Kiln API)`, email: API_COMMIT_EMAIL },
        }),
      });
      if (put.ok) {
        const out = await put.json();
        await notePublish(env, tok.repo, { by: 'person' });
        return json({ ok: true, commit: { sha: out.commit?.sha, url: out.commit?.html_url }, applied, skipped, revs: revsAfter(source, html, key => keyInScope(key, tok.keys)) });
      }
      const err = await put.json().catch(() => ({}));
      const conflict = put.status === 409 || (put.status === 422 && /sha/i.test(err.message || ''));
      if (!conflict) return json({ error: 'commit failed', detail: err.message || String(put.status) }, 502);
    }
    await publishNotTaken(env, tok.repo, 'api');   // after the tries (problems.js)
    return json({ error: 'conflict: page changed while editing, try again' }, 409);
  } catch {
    return json({ error: 'could not apply edits safely' }, 502);
  }
}

// ─── GitHub proxy for editor sessions ────────────────────────────────────────

// Paths an invited editor must never be allowed to write: domain/redirect
// config and CI workflow files. Blocking these is defense-in-depth against a
// redeemed (non-GitHub) editor overwriting CNAME, _redirects, _headers, or
// .github/* to hijack the domain or inject Actions. Admins (direct GitHub
// token) are unaffected — this only gates PROXIED editor writes.
function isSensitivePath(p) {
  const path = String(p || '').replace(/^\/+/, '');
  if (path.split('/').some(s => s === '..' || s === '.')) return true; // never let traversal through
  const lower = path.toLowerCase();
  // Domain/redirect/header config.
  if (/^\.github\//.test(path) || /^cname$/i.test(path) || /^_redirects$/i.test(path) || /^_headers$/i.test(path)) return true;
  // Code that a host EXECUTES at the edge or at build time — an editor writing
  // any of these escalates from content into running code / deploy hijack.
  // Matched at ANY path depth (not just root) so nested build dirs can't slip by.
  //   Cloudflare Pages Functions, advanced-mode worker, Jekyll plugins. Pages and pictures in a folder of that name
  //   (a hall's "Functions" page) are run by nobody: they are content, and pass the content guard like any other.
  if ((/(^|\/)functions\//.test(lower) && !/\.(html?|png|jpe?g|gif|webp|avif|pdf)$/.test(lower)) || /(^|\/)_worker\.js$/i.test(lower) || /(^|\/)_plugins\//.test(lower)) return true;
  //   Host build/deploy config (Netlify, Vercel, Cloudflare, GitLab, Docker, npm scripts, Jekyll…)
  if (/(^|\/)(netlify\.toml|vercel\.json|wrangler\.toml|dockerfile|procfile|package\.json|package-lock\.json|_config\.ya?ml|gemfile|now\.json|render\.yaml)$/i.test(lower)) return true;
  //   Any CI/workflow YAML, and dotfiles that change tooling.
  if (/(^|\/)\.[^/]+\.ya?ml$/i.test(lower) || /workflows\/[^/]+\.ya?ml$/i.test(lower) || /(^|\/)\.npmrc$/i.test(lower)) return true;
  //   Executable/script assets — an editor writes content, never code. Blocking
  //   these stops a scoped editor committing JS/WASM the page could load (which
  //   would run with the site's full privileges) and complements the HTML
  //   content guard (checkDocumentWrite) below.
  if (/\.(m?js|cjs|jsx|tsx?|wasm)$/i.test(lower)) return true;
  return false;
}

/**
 * A page a host would answer a script's address with: /x.js is x.js.html or x.js/index.html, and a page that names /x.js
 * runs what it gets. An invited editor makes no such page. One that is there already (a post in next.js/) is edited as any.
 */
const answersForScript = (p) => isHtmlPath(p) && /\.(m?js|cjs|jsx|tsx?|wasm)(\.html?)?(\/|$)/i.test(String(p));

// Allowlist of the exact GitHub endpoints the editor/admin frontend uses.
// `exact` rules match the path verbatim (after stripping any querystring);
// `prefix` rules match the path or anything beneath it. The repo-root rule is
// EXACT-only so it can never act as a catch-all wildcard over /repos/<r>/*.
const PROXY_RULES = [
  // Repo root (metadata) — exact match only.
  { methods: ['GET'], exact: r => `/repos/${r}` },
  // File contents (read + write a single path, and list a directory).
  { methods: ['GET', 'PUT'], prefix: r => `/repos/${r}/contents/` },
  { methods: ['GET'], exact: r => `/repos/${r}/contents` },
  // Commit list + per-commit combined status.
  { methods: ['GET'], exact: r => `/repos/${r}/commits` },
  { methods: ['GET'], prefix: r => `/repos/${r}/commits/` },
  // Deployments + their statuses.
  { methods: ['GET'], exact: r => `/repos/${r}/deployments` },
  { methods: ['GET'], prefix: r => `/repos/${r}/deployments/` },
  // Low-level git data (refs, commits/<sha>, trees) — reads.
  { methods: ['GET'], prefix: r => `/repos/${r}/git/` },
  // Low-level git data — writes for the "+ New post" flow.
  { methods: ['POST'], exact: r => `/repos/${r}/git/blobs` },
  { methods: ['POST'], exact: r => `/repos/${r}/git/trees` },
  { methods: ['POST'], exact: r => `/repos/${r}/git/commits` },
  { methods: ['POST', 'PATCH'], exact: r => `/repos/${r}/git/refs` },
  { methods: ['POST', 'PATCH'], prefix: r => `/repos/${r}/git/refs/` },
];

// The largest body the proxy will read from an editor session: one file at the
// upload ceiling, base64-encoded, plus room for the JSON around it.
const PROXY_BODY_MAX = Math.ceil(UPLOAD_MAX_BYTES * 4 / 3) + 256 * 1024;
// The longest body of a new blob that no check on the body can refuse, going
// by its declared length alone. A blob is refused when what it holds is over
// the upload ceiling, and that is counted after decoding: base64 text decodes
// to three quarters of its length, plain text to at most three bytes for each
// byte sent (a byte that is not UTF-8 is read as U+FFFD, which is three). So a
// body of a third of the ceiling or less passes whatever is in it.
const BLOB_NEVER_REFUSED_MAX = Math.floor(UPLOAD_MAX_BYTES / 3);
function blobNeverRefused(request) {
  const declared = request.headers.get('Content-Length') || '';
  return /^\d+$/.test(declared) && Number(declared) <= BLOB_NEVER_REFUSED_MAX;
}
// Git modes for an ordinary file. Symlinks (120000) and submodules (160000)
// are never something an editor session commits.
const REGULAR_FILE_MODES = ['100644', '100755'];

/**
 * Read a request body as text, giving up once it passes `max` bytes, so an
 * oversized upload is turned away without being held in memory whole. Decoded
 * as it streams in — no second full-size copy. Returns { text } or
 * { tooLarge: true }.
 */
/**
 * POST /usage/ping (usage.js). The connection is counted in Cloudflare's rate limiter and written nowhere; the body
 * is at most PING_MAX_BYTES and only its fixed fields are kept. 204 when kept, 404 while the switch is off.
 */
async function usagePing(request, env) {
  const plain = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), 'Cache-Control': 'no-store' } });
  if (!usageReceiverOn(env)) return plain(404, { error: 'not found' });
  if (request.method !== 'POST') return plain(405, { error: 'POST only' });
  const limiter = env.RL_ROOMY || env.RL;
  if (limiter) {
    const { success } = await limiter.limit({ key: `usage:${connectionGroup(addressOf(request))}` });
    if (!success) return tooOften(env, request, { limit: 'usage_address' });
  }
  const got = await readBodyCapped(request, PING_MAX_BYTES);
  if (got.tooLarge) return plain(413, { error: 'too_large' });
  const read = readPing(got.text);
  if (read.error) return plain(read.status, { error: read.error });
  let said;
  try { said = await receivePing(env, read.ping); }
  catch (e) { console.warn(JSON.stringify({ evt: 'usage_ping_not_kept', detail: String(e?.message || e).slice(0, 160) })); return plain(503, { error: 'not_kept' }); }
  if (said.status === 429) return tooOften(env, request, { limit: 'usage_install' });
  return plain(said.status, said.status === 204 ? undefined : { error: 'not found' });
}

function proxyAllowed(method, path, repo) {
  const clean = path.split('?')[0]; // strip querystring before matching
  return PROXY_RULES.some(rule => {
    if (!rule.methods.includes(method)) return false;
    if (rule.exact) return clean === rule.exact(repo);
    if (rule.prefix) return clean.startsWith(rule.prefix(repo));
    return false;
  });
}

// Suggest-mode publish guard: a suggest-mode editor edits normally but cannot
// land anything on the live branch — their Publish goes through /suggestions,
// and the only DIRECT writes allowed are to kiln scratch branches (kiln-… /
// kiln/…, e.g. kiln-drafts and kiln/suggest-* previews). Enforced fail-closed:
//   • PUT /contents: the body's `branch` must name a kiln branch. An absent
//     branch means the repo default — blocked, as is main/master/anything else.
//   • PATCH /git/refs/heads/<b>: only kiln heads may move.
//   • POST /git/refs: may only create refs/heads/kiln* heads. Tag refs are left
//     to the existing rules (named versions are feature-gated away from suggest
//     editors, so no extra machinery here).
// Reads are untouched, as are the git-data POSTs (blobs/trees/commits) — those
// become visible only when a ref points at them, and refs are guarded above.
// `body` is the request's parsed JSON body (null when absent/non-JSON, which
// for PUT /contents means no branch → blocked). Exported for unit tests.
const KILN_BRANCH_RE = /^kiln[/-]/;
/**
 * Did a write that GitHub accepted change what a site's branch holds? A file
 * put on a branch or removed from one does, and so does moving a branch to a
 * new commit. A blob, a tree or a commit by itself changes no branch, and
 * Kiln's own scratch branches (drafts, the preview of a suggestion) are not
 * the site. It decides when `notePublish` (cloud.js) records a publish.
 * `body` is what was sent, as text or already read.
 */
function savesToSite(method, ghPath, body) {
  let clean = String(ghPath || '').split('?')[0];
  try { clean = decodeURIComponent(clean); } catch { /* judged as it was written */ }
  if ((method === 'PUT' || method === 'DELETE') && clean.includes('/contents/')) {
    let sent = body;
    if (typeof sent === 'string') { try { sent = JSON.parse(sent); } catch { sent = null; } }
    const branch = sent && typeof sent === 'object' ? sent.branch : undefined;
    return !(typeof branch === 'string' && KILN_BRANCH_RE.test(branch));   // no branch named is the repository's own
  }
  const head = /\/git\/refs\/heads\/(.+)$/.exec(clean);
  return method === 'PATCH' && !!head && !KILN_BRANCH_RE.test(head[1]);
}
function suggestWriteViolation(method, path, body) {
  const deny = 'suggest-mode: publish goes through suggestions';
  let clean = String(path).split('?')[0];
  // Decode before matching: GitHub's router accepts %2F-encoded refs, so
  // `/git/refs/heads%2Fmain` must be judged as `/git/refs/heads/main`.
  try { clean = decodeURIComponent(clean); } catch { /* malformed — judge raw */ }
  if (method === 'PUT' && clean.includes('/contents/')) {
    const branch = body && typeof body.branch === 'string' ? body.branch : '';
    if (!KILN_BRANCH_RE.test(branch)) return deny;
  }
  const heads = /\/git\/refs\/heads\/(.+)$/.exec(clean);
  if (method === 'PATCH' && heads && !KILN_BRANCH_RE.test(heads[1])) return deny;
  if (method === 'POST' && /\/git\/refs$/.test(clean)) {
    const ref = body && typeof body.ref === 'string' ? body.ref : '';
    if (ref.startsWith('refs/heads/') && !KILN_BRANCH_RE.test(ref.slice('refs/heads/'.length))) return deny;
  }
  return null;
}

/**
 * The file a request to a repository's contents names, as GitHub reads it: everything after the first /contents/ of
 * that repository, decoded once. A folder of a site may be called "contents" too. null for a name that is not a plain
 * path to a file (an empty or a dot segment, a backslash, a control character, or text that cannot be decoded).
 */
function contentsFile(cleanPath, repo) {
  const before = `/repos/${repo}/contents/`;
  if (!cleanPath.startsWith(before)) return null;
  let file;
  try { file = decodeURIComponent(cleanPath.slice(before.length)); } catch { return null; }
  if (/[\\\u0000-\u001f\u007f]/.test(file) || file.split('/').some(s => !s || s === '.' || s === '..')) return null;
  return file;
}

// Path traversal guard (ALL methods, editors and owners): the allowlist and
// the owner's repository check match on the raw path, but GitHub's fetch
// collapses `..` — so `/repos/OWNER/A/contents/../../B/…` passes a
// `startsWith` prefix yet lands on repo B. Any `..` segment, decoded, is
// refused before it can slip past either.
function proxyPathTraverses(ghPath) {
  let decoded;
  try { decoded = decodeURIComponent(ghPath); } catch { return true; }   // what cannot be read cannot be judged
  return /(^|[/\\])\.\.([/\\]|$)/.test(decoded) || /%2e%2e/i.test(ghPath);
}

// What GitHub says about an answer that the editor may want besides its body.
/** No browser keeps an answer that came from GitHub through this service: the next read is the file as it is now. */
const GH_ANSWER_CACHE = 'no-store';
const OWNER_PASS_HEADERS = ['content-type', 'etag', 'last-modified', 'link', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-github-request-id'];

/**
 * The /gh/* proxy for an owner session: the owner's own token, on the one
 * repository the session is for (and GET /user). No content guard, no page
 * or section limits, no tool grants: an owner may do anything in their own
 * repository, as they could with the token in the browser. GitHub's status
 * and body come back as they are.
 */
async function ownerProxy(request, env, owner, ghPath) {
  const { sess } = owner;
  if (isKeptSession(sess)) return keptProxy(request, env, owner, ghPath);
  if (proxyPathTraverses(ghPath)) return json({ error: 'bad path' }, 400);
  const clean = ghPath.split('?')[0];
  if (await answersAsAnother(env, sess.repo, sess.rid)) return sessionRepoChanged();
  let forward = null;
  if (clean === '/user') {
    if (request.method === 'GET') forward = ghPath;
  } else {
    // A site whose config has the name from before a rename asks by that
    // name; when the records say it is this session's repository, the
    // request goes out under the session's own name (as for editors).
    const asked = /^\/repos\/([\w.-]+\/[\w.-]+)(?=[/?]|$)/.exec(ghPath);
    if (asked && (sameName(asked[1], sess.repo) || await sameOnRecord(env, asked[1], sess.repo))) {
      forward = `/repos/${sess.repo}${ghPath.slice(asked[0].length)}`;
    }
  }
  if (!forward) return json({ error: OWNER_SCOPE, code: 'owner_scope' }, 403);

  const headers = { Authorization: `Bearer ${sess.token}`, Accept: request.headers.get('Accept') || 'application/vnd.github+json', 'User-Agent': UA };
  for (const h of ['If-None-Match', 'If-Modified-Since']) { const v = request.headers.get(h); if (v) headers[h] = v; }
  let body;
  if (!['GET', 'HEAD'].includes(request.method)) {
    const read = await readBodyCapped(request, PROXY_BODY_MAX);
    if (read.tooLarge) return json({ error: FILE_MESSAGES.size, code: 'file_size' }, 413);
    body = read.text;
    headers['Content-Type'] = 'application/json';
  }
  let res;
  try { res = await fetch(`${GH}${forward}`, { method: request.method, headers, body }); }
  catch { return json({ error: GITHUB_UNREACHABLE, code: 'github_unreachable' }, 502); }
  if (res.status === 401) { await endOwnerSession(env, request, owner); return signinEnded(); }
  if (res.ok && body !== undefined && savesToSite(request.method, forward, body)) await notePublish(env, sess.repo, { by: 'person' });
  else if (body !== undefined && refusedAtDoor(res.status) && savesToSite(request.method, forward, body)) await publishNotTaken(env, sess.repo, 'owner');   // the problem tally (problems.js)
  return ownerAnswer(res);
}

/** GitHub's answer, handed back to an owner's editor. */
function ownerAnswer(res) {
  const out = new Headers();
  for (const h of OWNER_PASS_HEADERS) { const v = res.headers.get(h); if (v) out.set(h, v); }
  if (!out.has('content-type')) out.set('content-type', 'application/json');
  // With GitHub's "last changed" day and no rule for keeping, a browser keeps
  // the answer for a tenth of the file's age and reads the file from that copy
  // long after it has changed. What goes through here is never to be kept.
  out.set('cache-control', GH_ANSWER_CACHE);
  return new Response(res.body, { status: res.status, headers: out });
}

// What the editor of a site whose files Kiln keeps may change with the
// service's own token: files, and the git objects and branches a save is made
// of. The repository itself, its settings, its hooks and anything under
// .github (workflows) are never written this way.
const KEPT_WRITES = [
  ['PUT', /^\/contents\/.+/],
  ['DELETE', /^\/contents\/.+/],
  ['POST', /^\/git\/(?:blobs|trees|commits|refs)$/],
  ['PATCH', /^\/git\/refs\/heads\/.+/],
];
const underDotGithub = (p) => String(p || '').split('/').some(part => part.toLowerCase() === '.github');
// The refs the editor makes: a branch (`kiln-drafts`, a suggestion's
// `kiln/...`), and the tag a named version is kept as,
// `refs/tags/kiln/<seconds>-<slug>` (the editor's slugifyVersionName). No other
// kind of ref is made with the service's token.
const KEPT_NEW_REF = /^refs\/(?:heads\/.+|tags\/kiln\/\d{1,15}-[a-z0-9][a-z0-9-]{0,39})$/;
function keptWriteAllowed(method, rest, parsed) {
  let p = rest.split('?')[0];
  try { p = decodeURIComponent(p); } catch { return false; }
  if (!KEPT_WRITES.some(([m, re]) => m === method && re.test(p))) return false;
  if (p === '/git/refs' && !(parsed && typeof parsed.ref === 'string' && KEPT_NEW_REF.test(parsed.ref))) return false;
  if (p.startsWith('/contents/') && underDotGithub(p.slice('/contents/'.length))) return false;
  if (p === '/git/trees' && (!parsed || !Array.isArray(parsed.tree) || parsed.tree.some(e => underDotGithub(e && e.path)))) return false;
  return true;
}
// What the editor of a site whose files Kiln keeps reads with the service's
// own token: the repository itself, its files, the git objects, branches and
// commits a save is made of, and what says a publish is live (deployments and
// a commit's status). Nothing else GitHub serves under the repository, such as
// who works on it, is asked for.
const KEPT_READS = /^(?:\/?|\/(?:contents|git|commits|branches|compare|deployments|statuses)(?:\/.*)?)$/;
function keptReadAllowed(rest) {
  let p = rest.split('?')[0];
  try { p = decodeURIComponent(p); } catch { return false; }
  return KEPT_READS.test(p);
}
/**
 * Whether the owner of a site whose files Kiln keeps may have this file
 * written for them. It is the proxy's own rule for a contents write, asked by
 * the places that write a file with the service's token and not through the
 * proxy: a scheduled change, when it is made and again when it goes out.
 */
function keptFileWriteAllowed(path) {
  if (typeof path !== 'string' || !path) return false;
  const rest = '/contents/' + path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  return !proxyPathTraverses(rest) && keptWriteAllowed('PUT', rest, null);
}
/**
 * The same rule for the routes that write a site's content files (/source/...): the owner of a
 * site Kiln keeps is an owner there too, and the service writes with its own token, so a file
 * Kiln does not change for them is refused before anything else is looked at. Null when the
 * file may be written, or when the person is not such an owner.
 */
const KEPT_FILE_NOT_CHANGED = 'Kiln does not change this file. It changes the pages and files of your site, and never anything in the .github folder. Choose another page or file.';
const keptSourceRefusal = (actor, file) => (actor && actor.kept && !keptFileWriteAllowed(file) ? json({ error: KEPT_FILE_NOT_CHANGED, code: 'kept_file' }, 403) : null);

/** Said at /schedule to the owner of a site Kiln keeps, for a file Kiln does not change for them. */
const KEPT_FILE_NOT_SCHEDULED = 'Kiln does not change this file, so nothing was scheduled. It changes the pages and files of your site, and never anything in the .github folder. Choose another page or file and schedule it again.';

/**
 * The /gh proxy for the owner of a site whose files Kiln keeps. They have no
 * GitHub account, so GET /user is answered here, and what is asked of their
 * one repository goes out with the app's installation token for it, a write
 * carrying them as its author. Nothing else is sent. A 401 from GitHub is
 * about the service's own token and never about the person: the token is
 * dropped and asked for again, once, and the session stays as it is. When the
 * site's plan has ended, reading still works and nothing is written.
 */
async function keptProxy(request, env, owner, ghPath) {
  const { sess } = owner;
  if (proxyPathTraverses(ghPath)) return json({ error: 'bad path' }, 400);
  const scope = () => json({ error: OWNER_SCOPE, code: 'owner_scope' }, 403);
  if (ghPath.split('?')[0] === '/user') {
    return request.method === 'GET' ? json({ login: sess.login, name: sess.login, id: null, kept: true }) : scope();
  }
  const asked = /^\/repos\/([\w.-]+\/[\w.-]+)(?=[/?]|$)/.exec(ghPath);
  if (!asked || !sameName(asked[1], sess.repo)) return scope();
  if (await answersAsAnother(env, sess.repo, sess.rid)) return sessionRepoChanged();
  const rest = ghPath.slice(asked[0].length);
  const write = !['GET', 'HEAD'].includes(request.method);
  if (!write && !keptReadAllowed(rest)) return scope();
  const headers = { Accept: request.headers.get('Accept') || 'application/vnd.github+json', 'User-Agent': UA };
  for (const h of ['If-None-Match', 'If-Modified-Since']) { const v = request.headers.get(h); if (v) headers[h] = v; }
  let body;
  if (write) {
    const read = await readBodyCapped(request, PROXY_BODY_MAX);
    if (read.tooLarge) return json({ error: FILE_MESSAGES.size, code: 'file_size' }, 413);
    let parsed = null;
    try { parsed = JSON.parse(read.text); } catch { parsed = null; }
    if (!keptWriteAllowed(request.method, rest, parsed)) return scope();
    if (await repoPlanEnded(env, sess.repo)) return json({ error: PLAN_ENDED_NO_PUBLISH, code: 'plan_ended' }, 403);
    const fields = !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
    if (fields) delete parsed.committer;   // the committer stays the Kiln bot, whatever the page sent
    body = stampedBody(fields ? JSON.stringify(parsed) : read.text, parsed, rest, viaKiln(sess.login, sess.email));
    headers['Content-Type'] = 'application/json';
  }
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let token = null;
    try { token = await installationToken(env, sess.repo); } catch { token = null; }
    if (!token) return json({ error: GITHUB_UNREACHABLE, code: 'github_unreachable' }, 502);
    try { res = await fetch(`${GH}/repos/${sess.repo}${rest}`, { method: request.method, headers: { ...headers, Authorization: `Bearer ${token}` }, body }); }
    catch { return json({ error: GITHUB_UNREACHABLE, code: 'github_unreachable' }, 502); }
    if (res.status !== 401) {
      if (write && res.ok && savesToSite(request.method, rest, body)) await notePublish(env, sess.repo, { by: 'person' });
      else if (write && refusedAtDoor(res.status) && savesToSite(request.method, rest, body)) await publishNotTaken(env, sess.repo, 'owner');   // the problem tally (problems.js)
      return ownerAnswer(res);
    }
    await env.KILN.delete(`itok:${sess.repo}`);   // the service's own token went stale: ask for a new one
  }
  return json({ error: GITHUB_UNREACHABLE, code: 'github_unreachable' }, 502);
}

async function ghProxy(request, env, ghPath) {
  // An owner session found by routeRequest: the owner's branch, and only that.
  const owner = owners.get(request);
  if (owner) return ownerProxy(request, env, owner, ghPath);
  const sessId = request.headers.get('X-Kiln-Session') || '';
  if (!/^[a-f0-9]{64}$/.test(sessId)) return json({ error: 'missing session' }, 401);
  // The stored expiry counts, not only KV's TTL, and the People list as it is now (editorSession).
  const sess = await editorSession(env, sessId);
  if (!sess) return json({ error: 'session expired' }, 401);
  if (sess.role !== 'editor') return json({ error: 'not an editor session' }, 403);
  // Everything below reaches GitHub by the session's name. If that name now
  // answers as another repository than the one the session was made for,
  // nothing is asked of it: the session is refused as an ended one is.
  if (await answersAsAnother(env, sess.repo, sess.rid)) return sessionRepoChanged();
  // The browser is already turned away once a Cloud plan ends; this stops a
  // session that is used from outside a browser, too.
  if (await repoPlanEnded(env, sess.repo)) return json({ error: PLAN_ENDED_NO_PUBLISH, code: 'plan_ended' }, 403);

  // A site whose config still has the name from before a rename or a transfer
  // asks for /repos/<that name>/…. When the worker's records say it is the
  // repository this session is on, the request is carried out under the
  // session's own name. Any other name falls through to the allowlist below
  // and is refused there, as it always was.
  {
    const asked = /^\/repos\/([\w.-]+\/[\w.-]+)(?=[/?]|$)/.exec(ghPath);
    if (asked && asked[1] !== sess.repo && await sameOnRecord(env, asked[1], sess.repo)) {
      ghPath = `/repos/${sess.repo}${ghPath.slice(asked[0].length)}`;
    }
  }

  if (proxyPathTraverses(ghPath)) return json({ error: 'bad path' }, 400);
  // A write says all it has to say in its body, and the body is what is checked below. Nothing beside it reaches GitHub.
  if (!['GET', 'HEAD'].includes(request.method)) ghPath = ghPath.split('?')[0];

  if (!proxyAllowed(request.method, ghPath, sess.repo)) {
    return json({ error: 'path not allowed', path: ghPath }, 403);
  }

  // Defense-in-depth + per-editor scope: editors may not write domain/redirect/CI
  // config, nor anything outside the paths granted to them in People & access.
  const cleanPath = ghPath.split('?')[0];
  const isWrite = !['GET', 'HEAD'].includes(request.method);

  // Review-mode sessions are comment-only: the proxy is read-only for them.
  if (sess.mode === 'review' && isWrite) {
    return json({ error: 'review-mode: comment-only access' }, 403);
  }

  // ONE capped read of the body, shared by every check below and by the
  // forward to GitHub. The cap is the size ceiling on what an editor session
  // can send at all: an oversized upload is refused before it is buffered
  // whole, let alone parsed. `parsedBody` stays null for an absent or non-JSON
  // body, which every guard below treats as "nothing to vouch for".
  let rawBody = '';
  let parsedBody = null;
  // A picture arrives as POST …/git/blobs, and its body is the largest thing
  // an editor session sends. When its declared length says that no check
  // below can refuse it (BLOB_NEVER_REFUSED_MAX), the installation token is
  // asked for now, so the body is not held while the service waits on KV or
  // on GitHub. Every other blob keeps the order it had (body, checks, token),
  // so a request refused for what its body holds still costs no token.
  const isBlobPost = request.method === 'POST' && /\/git\/blobs$/.test(cleanPath);
  let itok = null;
  if (isBlobPost && blobNeverRefused(request)) {
    itok = await installationToken(env, sess.repo);
    if (!itok) return json({ error: 'app not installed on repo', repo: sess.repo }, 503);
  }
  if (isWrite) {
    const read = await readBodyCapped(request, PROXY_BODY_MAX);
    if (read.tooLarge) return json({ error: FILE_MESSAGES.size, code: 'file_size' }, 413);
    rawBody = read.text;
    try { parsedBody = JSON.parse(rawBody); } catch { /* non-JSON */ }
  }

  // Suggest-mode sessions: direct writes may only touch kiln scratch branches —
  // publishing to the live branch goes through the suggestions queue. Checked
  // FIRST so a misdirected publish gets the intentional 403 before we spend
  // GitHub calls on content verification. A non-JSON body is branch-less.
  if (sess.mode === 'suggest' && isWrite) {
    const deny = suggestWriteViolation(request.method, ghPath, parsedBody);
    if (deny) return json({ error: deny }, 403);
  }

  if (request.method === 'PUT') {
    // The one PUT the allowlist has: a file, named by the whole of what follows the repository's /contents/.
    const filePath = contentsFile(cleanPath, sess.repo);
    if (!filePath) return json({ error: 'bad path' }, 400);
    if (isSensitivePath(filePath) || (!parsedBody?.sha && answersForScript(filePath))) return json({ error: 'forbidden path for editor' }, 403);
    // GitHub writes over a file only for a request that names its version (`sha`), so one without it adds.
    if (!pathInScope(filePath, sess.paths) && !memberPictureAllowed(filePath, sess.paths, !parsedBody?.sha)) return json({ error: 'outside your editing scope', path: filePath }, 403);
    // File-type gate: an editor writes pages, stylesheets and a short list of
    // inert uploads — never SVG/XML/XSL or anything else a browser or a build
    // would run. The type is judged from the path alone, so it is refused
    // before the body is even looked at; then size, then (for uploads) whether
    // the leading bytes are what the name claims.
    const refuseFile = (p) => json({ error: p.error, code: p.code, path: filePath }, p.status);
    const wrongType = uploadProblem(filePath);
    if (wrongType) return refuseFile(wrongType);
    if (!parsedBody || typeof parsedBody !== 'object') return json({ error: 'unreadable write body' }, 400);
    if (typeof parsedBody.content !== 'string') return json({ error: 'write needs content' }, 400);
    // Tool grants: a write no button offers this editor is refused here too.
    const needs = writeGrantNeeded(sess, filePath, { adds: !parsedBody.sha, branch: typeof parsedBody.branch === 'string' ? parsedBody.branch : '' });
    if (needs) return grantRefusal(needs, filePath);
    const unfit = uploadProblem(filePath, { size: base64Bytes(parsedBody.content), head: base64Head(parsedBody.content) });
    if (unfit) return refuseFile(unfit);
    // Content guard (C2): an editor session bypasses the browser's DOMPurify by
    // PUTting raw markup here. For HTML pages, refuse any write that INTRODUCES
    // executable markup (script/handlers/dangerous URLs/framing) not already in
    // the committed version. Fails CLOSED — a guard error blocks the write.
    let oldB64 = null;
    if (isHtmlPath(filePath)) {
      let newHtml;
      const curSha = parsedBody.sha;
      try { newHtml = utf8FromB64(parsedBody.content); }
      catch { return json({ error: 'unreadable write body' }, 400); }
      if (strictUtf8FromB64(parsedBody.content) === null) return json({ ...NOT_UTF8, path: filePath }, 403);
      let oldHtml = null;
      if (curSha) {
        // The page is compared with the file as the branch has it, not with whatever `sha` names: GitHub takes a new
        // file with the sha of any blob, and an editor can make a blob. A second look, because a file saved a moment
        // ago can still be missing from GitHub's answer.
        try {
          const itok0 = await installationToken(env, sess.repo);
          const h0 = { Authorization: `Bearer ${itok0}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
          const at = parsedBody.branch === undefined ? null : String(parsedBody.branch);
          let now = null;
          for (let look = 0; look < 2 && now?.sha !== curSha; look++) {
            if (look) await new Promise(r => setTimeout(r, 700));
            const res = await fetch(`${GH}/repos/${sess.repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}${at === null ? '' : `?ref=${encodeURIComponent(at)}`}`, { headers: h0 });
            if (!res.ok && res.status !== 404) return json({ error: 'could not verify page content safely' }, 502);
            now = res.ok ? await res.json() : null;
          }
          // What GitHub itself answers for a file that has changed since it was read: the editor reads it again.
          if (now?.sha !== curSha) return json({ message: `${filePath} does not match ${curSha}`, error: 'this page changed since it was read', code: 'changed' }, 409);
          oldB64 = (await withContent(h0, sess.repo, now)).content;
          oldHtml = utf8FromB64(oldB64);
        } catch { return json({ error: 'could not verify page content safely' }, 502); }
      }
      let bad = checkDocumentWrite(oldHtml, newHtml);
      // A new page may carry what one of the site's own page templates
      // carries (a copy of the owner's phone-menu script, say), and name a
      // script the site has. Only asked of GitHub when the page would
      // otherwise be refused or names a script, and read from the head of the
      // very branch this write names.
      if (!curSha && (bad || namesScripts(newHtml))) {
        const { templates, files } = await branchTemplates(env, sess.repo, parsedBody.branch, filePath);
        bad = checkNewPageWrite(newHtml, templates, { has: scriptThere(files, filePath, sess.repo) });
      }
      if (bad) return json({ error: 'blocked: editors cannot add scripts or executable markup to a page', detail: bad }, 403);
    }
    // Section scope: an editor limited to some parts of a page changes only
    // those parts, compared with the page's file as it is (GitHub takes the
    // write only if `sha` is still the file's current version). Drafts and
    // suggestion previews on kiln scratch branches are left to the check on
    // the way to the live branch.
    const toBranch = typeof parsedBody.branch === 'string' ? parsedBody.branch : '';
    if (hasSectionLimit(sess.keys) && !KILN_BRANCH_RE.test(toBranch)) {
      const r = sectionWriteRefusal(sess, filePath, { isNew: !parsedBody.sha, oldB64, newB64: parsedBody.content });
      if (r) return sectionRefused(r, filePath);
    }
  }
  // A blob is created before anything says where it will live, so the only
  // thing to hold it to here is the size ceiling. Its type is judged when a
  // commit gives it a path (commitDiffInScope).
  if (request.method === 'POST' && /\/git\/blobs$/.test(cleanPath) && parsedBody && typeof parsedBody.content === 'string') {
    const size = parsedBody.encoding === 'base64' ? base64Bytes(parsedBody.content) : new TextEncoder().encode(parsedBody.content).length;
    if (size > UPLOAD_MAX_BYTES) return json({ error: FILE_MESSAGES.size, code: 'file_size' }, 413);
  }
  // Nothing below reads a blob's parsed body again: the tree check is for
  // /git/trees, the ref check for /git/refs, and the author stamp for
  // /contents/ and /git/commits. It is the picture's base64 text a second
  // time, so it is let go here, and one copy, not two, is held through the
  // wait on GitHub. A repository whose own name puts one of those words in
  // the path keeps it, and is checked and stamped as it always was.
  if (isBlobPost && !/\/git\/refs(\/|$)/.test(cleanPath) && !ghPath.includes('/contents/') && !ghPath.includes('/git/commits')) parsedBody = null;
  // Non-JSON body — the allowlist already gated the route.
  if (request.method === 'POST' && /\/git\/trees$/.test(cleanPath) && parsedBody && Array.isArray(parsedBody.tree)) {
    const tree = parsedBody.tree;
    // A subtree entry (type:"tree") pulls in a whole subtree we can't see —
    // editors must submit blob-level entries only, each individually scoped.
    if (tree.some(e => e && e.type === 'tree')) {
      return json({ error: 'editors may not submit subtree entries' }, 403);
    }
    if (tree.some(e => e && isSensitivePath(e.path))) {
      return json({ error: 'forbidden path for editor' }, 403);
    }
    // Whether a picture for a members page is a new file is seen when the commit is made (commitDiffInScope).
    // The site's sitemap goes along with a new page; what was done to it is judged when the commit is made too (sitemapGoesAlong).
    const outside = tree.find(e => e && (!e.path || !(pathInScope(e.path, sess.paths) || memberPictureAllowed(e.path, sess.paths, true) || isSitemapPath(e.path))));
    if (outside) return json({ error: 'outside your editing scope', path: outside.path }, 403);
    // No deletes: a `sha: null` entry removes the file at that path.
    const gone = tree.find(e => e && e.sha === null);
    if (gone) return json({ error: NO_DELETE_MESSAGE, code: 'no_delete', path: gone.path }, 403);
    // Same file-type gate as a direct write, as early as the path is known.
    // Only regular files: a symlink would let an allowed name serve another
    // file's bytes.
    for (const e of tree) {
      if (!e) continue;
      if (!REGULAR_FILE_MODES.includes(String(e.mode))) return json({ error: 'editors may only commit regular files', path: e.path }, 403);
      if (isSitemapPath(e.path)) continue;
      const needs = writeGrantNeeded(sess, e.path);
      if (needs) return grantRefusal(needs, e.path);
      const unfit = uploadProblem(e.path, typeof e.content === 'string' ? { size: new TextEncoder().encode(e.content).length } : undefined);
      if (unfit) return json({ error: unfit.error, code: unfit.code, path: e.path }, unfit.status);
    }
  }

  if (!itok) itok = await installationToken(env, sess.repo);
  if (!itok) return json({ error: 'app not installed on repo', repo: sess.repo }, 503);

  // Git-data write scope (C1): `git/trees` is peeked above, but `git/commits`
  // and `git/refs` could otherwise point main at ANY tree/commit — bypassing
  // path scope (rollback the whole site, swap in an out-of-scope tree, inject
  // .github). Two guards make the whole Git-data write chain safe:
  //   • ref writes: forbid `force` (GitHub then enforces fast-forward-only, so a
  //     scoped editor can only ADVANCE the branch, never rewrite/rollback it);
  //   • commit creates: diff the proposed tree against its parent and require
  //     every changed path to be in-scope and non-sensitive.
  //   • ref writes also name the commit that goes live, so that commit is judged
  //     again there (refWriteCheck): a commit made somewhere else, or one that
  //     brings another branch's history with it, never passed the check above.
  if (!sess.admin && (request.method === 'POST' || request.method === 'PATCH')
      && /\/git\/refs(\/|$)/.test(cleanPath)) {
    if (parsedBody?.force) return json({ error: 'editors may not force-update refs' }, 403);
    const checked = await refWriteCheck(env, itok, sess, request.method, cleanPath, parsedBody);
    if (checked.refuse) return checked.refuse;
    // Forward only the fields that were judged.
    rawBody = JSON.stringify(checked.body);
    parsedBody = checked.body;
  }
  if (!sess.admin && request.method === 'POST' && /\/git\/commits$/.test(cleanPath)) {
    const scopeErr = await commitDiffInScope(env, itok, sess, rawBody);
    if (scopeErr) return scopeErr;
  }

  const headers = {
    Authorization: `Bearer ${itok}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': UA,
  };
  let body;
  if (isWrite) {
    headers['Content-Type'] = 'application/json';
    // Attribute the change to the human editor (committer stays the Kiln bot).
    body = stampedBody(rawBody, parsedBody, ghPath, editorStamp(sess));
  }
  const res = await fetch(`${GH}${ghPath}`, { method: request.method, headers, body });
  if (isWrite && res.ok && savesToSite(request.method, ghPath, parsedBody)) await notePublish(env, sess.repo, { by: 'editor' });
  else if (isWrite && refusedAtDoor(res.status) && savesToSite(request.method, ghPath, parsedBody)) await publishNotTaken(env, sess.repo, 'editor');   // the problem tally (problems.js)
  return new Response(res.body, { status: res.status, headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json', 'Cache-Control': GH_ANSWER_CACHE } });
}

// An editor session changes and adds files; it never removes one. Removing a
// page or a picture is the owner's call, made in the repository.
const NO_DELETE_MESSAGE = 'editors cannot delete files';

// The author every commit made through an editor session carries. The
// committer stays the Kiln bot.
const EDITOR_COMMIT_EMAIL = 'kiln-editor@users.noreply.github.com';
const STALE_WAIT_MS = 900;   // before a page whose words seem to have changed is read once more
const API_COMMIT_EMAIL = 'kiln-api@users.noreply.github.com';   // what an API token wrote, or suggested
function viaKiln(name, email = '') { return { name: `${name}${VIA_KILN}`, email: email || EDITOR_COMMIT_EMAIL }; }
function editorStamp(sess) { return viaKiln(sess.name); }
/**
 * The body of a write, with its human author on it when it writes a file or
 * makes a commit. Anything that is not a JSON object passes through untouched.
 */
function stampedBody(rawBody, parsedBody, ghPath, stamp) {
  if (parsedBody && typeof parsedBody === 'object' && (ghPath.includes('/contents/') || ghPath.includes('/git/commits'))) {
    parsedBody.author = stamp;
    return JSON.stringify(parsedBody);
  }
  return rawBody;
}
// Names are compared by their letters and digits only: git trims punctuation
// from the ends of a name, and that must not turn a real publish away.
const nameLetters = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;

/**
 * Judge a ref write from an editor session. A ref decides what is live, so
 * this is where "the worker checked that commit" has to be true.
 *
 *   PATCH …/git/refs/heads/<branch>   the new commit must sit directly on the
 *     branch's current head (one parent, no other history riding along), carry
 *     the author this worker stamps on the session's commits, and pass the same
 *     check as a commit created through the proxy: scope, file types, content.
 *   POST …/git/refs   a new branch or tag may only point at a commit the
 *     default branch already contains, or at the head of an existing branch.
 *
 * Returns { body } (the fields to forward) or { refuse: Response }.
 * Fails CLOSED: if GitHub cannot be asked, the write does not happen.
 */
async function refWriteCheck(env, itok, sess, method, cleanPath, body) {
  const refuse = (error, status = 403, extra = {}) => ({ refuse: json({ error, ...extra }, status) });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse('unreadable ref body', 400);
  const sha = String(body.sha || '').toLowerCase();
  if (!COMMIT_SHA_RE.test(sha)) return refuse('a ref needs a full commit sha', 400);
  let decoded = cleanPath;
  try { decoded = decodeURIComponent(cleanPath); } catch { /* judge raw */ }
  const repoPath = `/repos/${sess.repo}`;
  const gh = async (p) => {
    const r = await fetch(`${GH}${p}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    return { ok: r.ok, status: r.status, data: r.ok ? await r.json() : null };
  };
  const encRef = (name) => name.split('/').map(encodeURIComponent).join('/');
  try {
    if (method === 'PATCH') {
      const m = /\/git\/refs\/heads\/(.+)$/.exec(decoded);
      if (!m) return refuse('editors may only move branches');
      const branch = m[1];
      const cur = await gh(`${repoPath}/git/ref/heads/${encRef(branch)}`);
      if (!cur.ok) return cur.status === 404 ? refuse('no such branch', 404) : refuse('could not verify the branch', 502);
      const head = String(cur.data?.object?.sha || '');
      if (!COMMIT_SHA_RE.test(head)) return refuse('could not verify the branch', 502);
      if (sha === head) return { body: { sha } };   // already there: nothing moves
      const c = await gh(`${repoPath}/git/commits/${sha}`);
      if (!c.ok) return c.status === 404 ? refuse('no such commit in this repository') : refuse('could not verify the commit', 502);
      const parents = Array.isArray(c.data.parents) ? c.data.parents : [];
      if (parents.length !== 1 || parents[0].sha !== head) {
        return refuse('a branch can only move to a commit made directly on top of its current head', 403, { code: 'ref_not_direct' });
      }
      const stamp = editorStamp(sess);
      if (c.data.author?.email !== stamp.email || nameLetters(c.data.author?.name) !== nameLetters(stamp.name)) {
        return refuse('that commit was not made through this editing session', 403, { code: 'ref_foreign_commit' });
      }
      const bad = await commitDiffInScope(env, itok, sess, JSON.stringify({ tree: c.data.tree?.sha, parents: [head], message: c.data.message }), { branch });
      if (bad) return { refuse: bad };
      return { body: { sha } };
    }
    // POST: create a ref.
    const ref = typeof body.ref === 'string' ? body.ref : '';
    if (!/^refs\/(heads|tags)\/[^\s~^:?*\[\\]+$/.test(ref)) return refuse('editors may only create branches and tags', 403);
    if (ref === 'refs/heads/kiln-drafts' && !hasGrant(sess, 'draft')) return { refuse: grantRefusal('draft') };
    const repo = await gh(repoPath);
    const base = repo.ok && typeof repo.data.default_branch === 'string' ? repo.data.default_branch : '';
    if (!base) return refuse('could not verify the repository', 502);
    const cmp = await gh(`${repoPath}/compare/${sha}...${encRef(base)}`);
    if (cmp.ok && (cmp.data.status === 'identical' || cmp.data.status === 'ahead') && cmp.data.behind_by === 0) return { body: { ref, sha } };
    if (!cmp.ok && cmp.status !== 404) return refuse('could not verify the commit', 502);
    // A site published from a branch other than the default one starts its
    // drafts from that branch's head.
    const branches = await gh(`${repoPath}/branches?per_page=100`);
    if (!branches.ok) return refuse('could not verify the commit', 502);
    if ((branches.data || []).some(b => b?.commit?.sha === sha)) return { body: { ref, sha } };
    return refuse('a new branch or version must start from a commit the site already has', 403, { code: 'ref_not_ancestor' });
  } catch (err) {
    return refuse('could not verify the ref', 502, { detail: String(err.message || err) });
  }
}

/**
 * The site's page templates a new file at `path` could have been made from,
 * as the head of `branch` has them (no branch named: the default branch, where
 * GitHub puts such a write). Read the way a commit's "before" files are: the
 * branch's head commit, its tree, then each template by the blob that tree
 * names. A branch is asked for under refs/heads, so a tag of the same name is
 * never read in its place. Three or four small requests and one per template
 * found. Anything that cannot be read for sure gives no templates, and the
 * page is then held to what any new file may carry.
 */
async function branchTemplates(env, repo, branch, path) {
  const none = { templates: [], files: [] };
  if (branch !== undefined && (typeof branch !== 'string' || !branch)) return none;
  try {
    const itok = await installationToken(env, repo);
    if (!itok) return none;
    const gh = async (p) => {
      const r = await fetch(`${GH}${p}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
      if (!r.ok) throw new Error(`gh ${p} ${r.status}`);
      return r.json();
    };
    let name = branch;
    if (name === undefined) name = (await gh(`/repos/${repo}`)).default_branch;
    if (typeof name !== 'string' || !name) return none;
    const ref = await gh(`/repos/${repo}/git/ref/heads/${name.split('/').map(encodeURIComponent).join('/')}`);
    const head = String(ref?.object?.sha || '');
    if (!COMMIT_SHA_RE.test(head)) return none;
    const commit = await gh(`/repos/${repo}/git/commits/${head}`);
    const tree = await gh(`/repos/${repo}/git/trees/${commit.tree.sha}?recursive=1`);
    if (tree.truncated) return none;
    const wanted = new Set(templatePathsFor(path));
    const out = [];
    for (const e of tree.tree || []) {
      if (e.type !== 'blob' || !wanted.has(e.path)) continue;
      out.push(utf8FromB64((await gh(`/repos/${repo}/git/blobs/${e.sha}`)).content));
    }
    return { templates: out, files: (tree.tree || []).filter(e => e.type === 'blob').map(e => e.path) };
  } catch { return none; }
}

/**
 * Is this change of the sitemap at `path` the one Kiln makes with a new page:
 * an entry for each page the same commit adds, and nothing else? Kiln's own
 * words for it are worked out here again and compared (sitemap.js addsOnly).
 * A page for members, a template, or one that says it is hidden is never told
 * to search engines, so an entry for one is not taken.
 *   read   a blob's base64 text by its sha
 */
async function sitemapGoesAlong(path, { before, after, changed, entry, read }) {
  if (!REGULAR_FILE_MODES.includes(String(entry.get(path).mode)) || !(entry.get(path).size <= UPLOAD_MAX_BYTES)) return false;
  const added = [];
  for (const p of changed) {
    if (!before.has(p) && isHtmlPath(p) && !saysOfItself(utf8FromB64(await read(after.get(p)))).hidden) added.push(p);
  }
  if (!added.length) return false;
  const [had, has] = [strictUtf8FromB64(await read(before.get(path))), strictUtf8FromB64(await read(after.get(path)))];
  return had !== null && has !== null && addsOnly({ path, before: had, after: has, added, files: before.keys(), fits: isOwnPage });
}

/**
 * Reject a proposed commit whose diff (vs its first parent) touches any path
 * outside the editor's scope or any sensitive path. Returns a 403 Response to
 * short-circuit, or null when the commit is in-scope. Fails CLOSED on any error.
 */
async function commitDiffInScope(env, itok, sess, bodyText, { branch } = {}) {
  let tree, parents, message;
  try { const b = JSON.parse(bodyText); tree = b.tree; parents = b.parents; message = b.message; }
  catch { return json({ error: 'unreadable commit body' }, 400); }
  if (!tree) return json({ error: 'commit needs a tree' }, 400);
  const gh = async (p) => {
    const r = await fetch(`${GH}${p}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
    if (!r.ok) throw new Error(`gh ${p} ${r.status}`);
    return r.json();
  };
  try {
    const newTree = await gh(`/repos/${sess.repo}/git/trees/${tree}?recursive=1`);
    // A truncated tree means we can only see PART of it — an out-of-scope change
    // beyond the cutoff would go unchecked, so refuse rather than fail open.
    const before = new Map();
    const parentSha = Array.isArray(parents) ? parents[0] : null;
    if (parentSha) {
      const pc = await gh(`/repos/${sess.repo}/git/commits/${parentSha}`);
      const pt = await gh(`/repos/${sess.repo}/git/trees/${pc.tree.sha}?recursive=1`);
      if (pt.truncated) return json({ error: 'repo too large to verify commit scope safely' }, 413);
      for (const e of pt.tree || []) if (e.type === 'blob') before.set(e.path, e.sha);
    }
    if (newTree.truncated) return json({ error: 'commit too large to verify scope safely' }, 413);
    const after = new Map();
    const entry = new Map();   // path → the new tree's entry (mode + size) for the file-type gate
    for (const e of newTree.tree || []) if (e.type === 'blob') { after.set(e.path, e.sha); entry.set(e.path, e); }
    const blobsRead = new Map();
    const blobB64 = async (sha) => {
      if (!blobsRead.has(sha)) {
        const r = await fetch(`${GH}/repos/${sess.repo}/git/blobs/${sha}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } });
        if (!r.ok) throw new Error(`blob ${sha} ${r.status}`);
        blobsRead.set(sha, (await r.json()).content);
      }
      return blobsRead.get(sha);
    };
    // Every path whose blob changed, was added, or was removed must be in scope.
    const changed = new Set();
    for (const [p, sha] of after) if (before.get(p) !== sha) changed.add(p);
    for (const p of before.keys()) if (!after.has(p)) changed.add(p);
    // The site's sitemap may go along with a new page, with that page's entry and nothing else (sitemapGoesAlong). A
    // sitemap in the editor's own folder is no exception: .xml is a type editors may not write.
    const along = new Set();
    for (const p of changed) {
      if (isSitemapPath(p) && !isSensitivePath(p) && before.has(p) && after.has(p) && await sitemapGoesAlong(p, { before, after, changed, entry, read: (sha) => blobB64(sha) })) along.add(p);
    }
    for (const p of changed) {
      if (isSensitivePath(p) || (!before.has(p) && answersForScript(p))) return json({ error: 'commit touches a forbidden path', path: p }, 403);
      if (along.has(p)) continue;
      if (!pathInScope(p, sess.paths) && !memberPictureAllowed(p, sess.paths, !before.has(p))) return json({ error: 'commit touches a path outside your scope', path: p }, 403);
    }
    // No deletes, however the tree was built: a `sha: null` entry, or a tree
    // sent without its base so that every file it leaves out is gone.
    for (const p of before.keys()) {
      if (!after.has(p)) return json({ error: NO_DELETE_MESSAGE, code: 'no_delete', path: p }, 403);
    }
    // File-type gate on the git-data path (staged uploads, new posts, any
    // multi-file commit): every file this commit adds or changes must be a
    // regular file of a type editors may write, under the size ceiling, and an
    // upload's leading bytes must be what its name says. Read from the tree
    // GitHub built, so it holds however the blobs were made. Fails CLOSED.
    const blobHead = async (sha) => {
      const r = await fetch(`${GH}/repos/${sess.repo}/git/blobs/${sha}`, { headers: { Authorization: `Bearer ${itok}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': UA } });
      if (!r.ok) throw new Error(`blob ${sha} ${r.status}`);
      // Raw media type: the body IS the file, so take the first bytes and hang
      // up. (If GitHub answers with the JSON envelope instead, read that.)
      if (!/param=raw/.test(r.headers.get('X-GitHub-Media-Type') || '')) return base64Head((await r.json()).content);
      const reader = r.body.getReader();
      let head = new Uint8Array(0);
      while (head.length < 48) {
        const { done, value } = await reader.read();
        if (done) break;
        head = concatBytes(head, value);
      }
      try { await reader.cancel(); } catch { /* already closed */ }
      return head;
    };
    for (const p of changed) {
      if (!after.has(p)) continue; // a removal carries nothing to judge
      const e = entry.get(p);
      if (!REGULAR_FILE_MODES.includes(String(e.mode))) return json({ error: 'editors may only commit regular files', path: p }, 403);
      if (along.has(p)) continue;
      const refuseFile = (problem) => json({ error: problem.error, code: problem.code, path: p }, problem.status);
      const wrongType = uploadProblem(p);
      if (wrongType) return refuseFile(wrongType);
      if (typeof e.size !== 'number') throw new Error(`no size for ${p}`);
      // Only an upload's bytes are sniffed, and only once it is known to fit.
      const sniff = isUploadKind(editorFileKind(p)) && e.size <= UPLOAD_MAX_BYTES;
      const unfit = uploadProblem(p, { size: e.size, head: sniff ? await blobHead(e.sha) : undefined });
      if (unfit) return refuseFile(unfit);
    }
    // Tool grants. The branch is only known once a ref is moved to the commit
    // (refWriteCheck); until then a commit is held to what its paths alone say.
    for (const p of changed) {
      const needs = writeGrantNeeded(sess, p, { adds: !before.has(p), branch });
      if (needs) return grantRefusal(needs, p);
    }
    // Content guard on the git-data write path (new post / multi-file commit):
    // for every changed HTML blob, diff its markup against the parent version and
    // refuse any newly-introduced executable content. Fails CLOSED on any error.
    const blobText = async (sha) => utf8FromB64(await blobB64(sha));
    for (const p of changed) {
      if (!isHtmlPath(p) || !after.has(p)) continue; // removals need no content check
      if (strictUtf8FromB64(await blobB64(after.get(p))) === null) return json({ ...NOT_UTF8, path: p }, 403);
      const newHtml = await blobText(after.get(p));
      const oldHtml = before.has(p) ? await blobText(before.get(p)) : null;
      const has = before.has(p) ? undefined : scriptThere(before.keys(), p, sess.repo);
      let bad = checkDocumentWrite(oldHtml, newHtml, { has });
      // A new page may carry what one of the site's own page templates
      // carries. The templates are read as every "before" text here is: from
      // the tree of the commit this one sits on (the branch's head, when a
      // branch is moved), never from the commit being judged, so a template
      // changed or added by this same commit does not count.
      if (bad && !before.has(p)) {
        const templates = [];
        for (const t of templatePathsFor(p)) if (before.has(t)) templates.push({ path: t, html: await blobText(before.get(t)) });
        // A site with no templates: the page the commit names as the one its
        // new page was made from stands in for one (sanitize-guard.js
        // madeFrom), from the same "before" tree, and only when this person
        // may edit all of that page themselves.
        const source = templates.length ? '' : madeFrom(message);
        if (source && before.has(source) && !isSensitivePath(source) && pathInScope(source, sess.paths) && !hasSectionLimit(sess.keys)) {
          templates.push({ path: source, html: await blobText(before.get(source)) });
        }
        if (templates.length) bad = checkNewPageWrite(newHtml, templates.map(t => t.html), { has: scriptThereOrIn(has, p, templates) });
      }
      if (bad) return json({ error: 'blocked: editors cannot add scripts or executable markup to a page', path: p, detail: bad }, 403);
    }
    // Section scope: each page this commit changes, compared with its parent
    // version, changes only the editor's parts; uploads pass; a new page, a
    // stylesheet or any other file does not. Held when the commit is made
    // (branch not known yet) and again when a branch is moved to it; a kiln
    // scratch branch (drafts, previews) is left to the check on the way live.
    if (hasSectionLimit(sess.keys) && !(typeof branch === 'string' && KILN_BRANCH_RE.test(branch))) {
      for (const p of changed) {
        if (!after.has(p)) continue;
        const html = isHtmlPath(p);
        const r = sectionWriteRefusal(sess, p, {
          isNew: !before.has(p),
          oldB64: html && before.has(p) ? await blobB64(before.get(p)) : null,
          newB64: html ? await blobB64(after.get(p)) : null,
        });
        if (r) return sectionRefused(r, p);
      }
    }
    return null;
  } catch (err) {
    return json({ error: 'could not verify commit scope', detail: String(err.message || err) }, 502);
  }
}

/**
 * The id of the repository that answers to a name the installation does not
 * list under that spelling, or null. It takes one look with a token for the
 * whole installation, which is used for that look only, handed back to GitHub
 * at once, and never kept or returned: every token installationToken gives
 * out is for one repository.
 */
async function repoIdForToken(repo, ask) {
  const wide = await ask({});
  if (!wide.ok) return null;
  const { token } = await wide.json().catch(() => ({}));
  if (!token) return null;
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };
  try {
    const r = await fetch(`${GH}/repos/${repo}`, { headers: h });
    const id = r.ok ? (await r.json().catch(() => ({}))).id : null;
    return Number.isInteger(id) ? id : null;
  } catch { return null; }
  finally { try { await fetch(`${GH}/installation/token`, { method: 'DELETE', headers: h }); } catch { /* it ends within the hour on its own */ } }
}

/**
 * The token a look (GET /cloud/sites/look) uses, with `handBack` for when the
 * look is done. A token kept for the repository (`itok:`) is shared with every
 * other request and is left alone. A new one is the look's alone and never
 * kept, so the look hands it back to GitHub, as repoIdForToken does its own.
 */
async function lookToken(env, repo) {
  const got = await installationToken(env, repo, { keep: false });
  if (!got || !got.token) return null;
  return { token: got.token, handBack: got.mine ? () => handBackToken(got.token) : async () => {} };
}

/** Ends an installation token at GitHub before its hour is up. */
async function handBackToken(token) {
  try { await fetch(`${GH}/installation/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA } }); }
  catch { /* it ends within the hour on its own */ }
}

/**
 * The App's token for one repository: the kept one (`itok:`) when there is one,
 * else a new one, kept for 50 minutes. With `keep: false` (a look) nothing is
 * kept, and the answer is `{ token, mine }`: `mine` when the token is new and
 * nobody else holds it.
 */
async function installationToken(env, repo, { keep = true } = {}) {
  const cached = await env.KILN.get(`itok:${repo}`);
  if (cached) return keep ? cached : { token: cached, mine: false };

  const creds = await env.KILN.get('app:creds', 'json');
  if (!creds) return null;
  const jwt = await appJwt(creds);
  const ghHeaders = { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'User-Agent': UA };

  const instRes = await fetch(`${GH}/repos/${repo}/installation`, { headers: ghHeaders });
  if (!instRes.ok) return null;
  const inst = await instRes.json();

  // The token is good for this one repository and for no other the
  // installation covers: in the organization where Kiln keeps sites' files,
  // one installation covers every customer's repository.
  const ask = (only) => fetch(`${GH}/app/installations/${inst.id}/access_tokens`, { method: 'POST', headers: { ...ghHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify(only) });
  let tokRes = await ask({ repositories: [String(repo).split('/')[1]] });
  // GitHub knows no repository of that name in the installation, though the
  // installation was found by it: the name is spelled as it was before a
  // rename or a transfer. The repository is asked for by its id instead.
  if (tokRes.status === 422) {
    const id = await repoIdForToken(repo, ask);
    if (id === null) return null;
    tokRes = await ask({ repository_ids: [id] });
  }
  if (!tokRes.ok) return null;
  const tok = await tokRes.json();

  if (!keep) return tok.token ? { token: tok.token, mine: true } : null;   // for a look (GET /cloud/sites/look), which keeps nothing
  await env.KILN.put(`itok:${repo}`, tok.token, { expirationTtl: 50 * 60 });
  // Once per fresh token (every 50 minutes for a site in use): put this
  // repository's id on record, so a later rename can be followed. Never in the
  // way of the token.
  try { await lookUpRepo(env, repo, tok.token); } catch { /* best effort */ }
  return tok.token;
}

// ─── Repository identity (KLR-08) ────────────────────────────────────────────
// Everything a site stores here is filed under the `owner/name` its
// kiln-config.js gives. A name is not an identity: a repository can be renamed
// or moved to another account, and GitHub then answers to the old name only
// until someone else takes it. A repository's numeric id never changes, so the
// worker keeps, for every repository it meets:
//
//   rid:<id>            → { id, name, was?, at, from?, moved? }
//                           name   the name its things are filed under
//                           from   names a move is still bringing things from
//   rname:<owner/name>  → { id, at }         which repository a name is (lowercased)
//   rsee:<owner/name>   → { id, name }       GitHub's last answer for a name, 10 minutes
//   rmove:<id>          → { id, to, at, done, cursor? }   how far an unfinished move has got
//
// With that it can follow a rename. When a site starts using the new name,
// what it stores moves there: the people list and the Kiln Cloud registration
// at once, then comment threads, suggestions, API tokens, member sign-ins and
// scheduled publishes in bounded steps (see "Moving what a repository
// stores" below). While a site still uses the old name, everything is read
// from wherever it is filed. And it can tell a rename from a takeover: an old
// name that now answers as a different repository gets nothing that is stored
// for the one that had it before.

/** GitHub's answer for a name, read with the App's token: { id, name } or null. Cached for ten minutes. */
async function repoIdentity(env, repo) {
  const cached = await env.KILN.get(`rsee:${repo.toLowerCase()}`, 'json');
  if (cached && Number.isInteger(cached.id)) return cached;
  const tok = await installationToken(env, repo);   // a fresh token looks the repository up itself
  if (!tok) return null;
  return (await env.KILN.get(`rsee:${repo.toLowerCase()}`, 'json')) || lookUpRepo(env, repo, tok);
}

/** Ask GitHub what `repo` is now (a renamed repository answers to its old name with its current one), and put it on record. */
async function lookUpRepo(env, repo, token) {
  const res = await fetch(`${GH}/repos/${repo}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': UA },
  });
  if (!res.ok) return null;
  const info = await res.json();
  if (!Number.isInteger(info.id) || typeof info.full_name !== 'string') return null;
  const seen = { id: info.id, name: info.full_name };
  await admitRepo(env, repo, seen);
  await env.KILN.put(`rsee:${repo.toLowerCase()}`, JSON.stringify(seen), { expirationTtl: 600 });
  return seen;
}

/**
 * Put a repository's id on record for the name a site uses, and say whether
 * the name may be used for it. False only when the name is on record as one
 * repository, with that repository's things still stored under it, while
 * GitHub now answers to it as another. That is a takeover of an old name, or
 * a repository deleted and made again: either way what is stored belongs to
 * the repository that had the name before, and the record is left as it is.
 * A name with nothing stored under it is free and becomes the new
 * repository's. Writes only what is new; never throws.
 */
async function admitRepo(env, repo, seen) {
  try {
    const nameKey = `rname:${repo.toLowerCase()}`;
    const had = await env.KILN.get(nameKey, 'json');
    const other = !!had && Number.isInteger(had.id) && had.id !== seen.id;
    if (other && await stillFiledUnder(env, repo, had.id)) return false;
    if (!had || other) {
      await env.KILN.put(nameKey, JSON.stringify({ id: seen.id, at: Date.now() }));
      // What was last heard about this name may be about the repository that
      // had it before: forget it, so nothing is followed on stale word.
      await env.KILN.delete(`rsee:${repo.toLowerCase()}`);
    }
    if (!(await env.KILN.get(`rid:${seen.id}`))) await env.KILN.put(`rid:${seen.id}`, JSON.stringify({ id: seen.id, name: repo, at: Date.now() }));
  } catch { /* storage trouble must not lock an owner out; the record is written next time */ }
  return true;
}

/** Read only: is `repo` on record as another repository than `seen`, with that repository's things still stored under it? */
async function nameTakenOver(env, repo, seen) {
  try {
    const had = await env.KILN.get(`rname:${repo.toLowerCase()}`, 'json');
    if (!had || !Number.isInteger(had.id) || had.id === seen.id) return false;
    return await stillFiledUnder(env, repo, had.id);
  } catch { return false; }
}

/**
 * Does the repository `id` still have things filed under `name`? This is what
 * holds a name against whoever GitHub says has it now: the people list, as
 * before, and equally comment threads, suggestions, scheduled publishes and
 * API tokens. Sign-ins need no look of their own: they are filed where the
 * people list is, and a move ends or moves them before it lets go of a name.
 *
 * Schedules and tokens are found by reading every one of them, so that is
 * done last and only when the repository's things are filed under this very
 * name; after a finished move nothing of it names the old one any more.
 * Read only. If storage cannot be asked the answer is yes: what cannot be
 * shown to be nobody's is not handed over.
 */
async function stillFiledUnder(env, name, id) {
  try {
    if (await env.KILN.get(`people:${name}`)) return true;
    const rec = await env.KILN.get(`rid:${id}`, 'json');
    const same = (n) => typeof n === 'string' && n.toLowerCase() === name.toLowerCase();
    if (movingFrom(rec).some(same)) return true;                 // a move away from this name is not finished
    // Followed by the release before this one: only its people moved, and
    // what else it left under this name has yet to be brought along.
    if (rec && same(rec.was) && !same(rec.name) && !rec.moved && !Array.isArray(rec.from)) return true;
    const home = !rec || same(rec.name);
    const spellings = [...new Set([name, ...(rec && same(rec.name) ? [rec.name] : [])])];
    for (const n of spellings) {
      if (n !== name && await env.KILN.get(`people:${n}`)) return true;
      if (await anyKey(env.KILN, `cmt:${n}:`) || await anyKey(env.KILN, `sug:${n}:`)) return true;
    }
    if (!home) return false;
    return (await anyNaming(env, 'sched:', spellings)) || (await anyNaming(env, 'atok:', spellings));
  } catch { return true; }
}

/** Is there any key at all under a prefix? */
async function anyKey(kv, prefix) {
  return (await kv.list({ prefix, limit: 1 })).keys.length > 0;
}

/** Is there a record under `prefix` whose `repo` is one of `names`? Reads them all: for the rare ask only. */
async function anyNaming(env, prefix, names) {
  let cursor;
  do {
    const page = await env.KILN.list({ prefix, cursor });
    for (const k of page.keys) {
      if (typeof k.metadata?.repo === 'string') { if (names.includes(k.metadata.repo)) return true; continue; }   // said beside it, so it need not be read
      const v = await env.KILN.get(k.name, 'json');
      if (v && names.includes(v.repo)) return true;
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return false;
}

/** The names a move is still bringing a repository's things from. Empty when nothing is moving. */
function movingFrom(rec) {
  return rec && Array.isArray(rec.from) ? rec.from.filter(n => typeof n === 'string' && n && n !== rec.name) : [];
}

/**
 * `repo` is not the name its repository's things are filed under, or nothing
 * says so yet. Ask GitHub which repository it is and answer with that
 * repository's record: `name` is where its things are filed, and `from` (see
 * movingFrom) the names a move is still bringing them from. When `repo` is
 * the name GitHub has for the repository now and its things are under
 * another, the move to `repo` begins here. null when there is nothing to
 * follow.
 */
async function followRepo(env, repo) {
  try {
    if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo || ''))) return null;
    const seen = await repoIdentity(env, repo);
    if (!seen) return null;
    const rec = await env.KILN.get(`rid:${seen.id}`, 'json');
    if (!rec || typeof rec.name !== 'string') return null;
    if (rec.name === repo) return movingFrom(rec).length ? rec : null;
    // A name that is on record as another repository, with that repository's
    // things still under it, is not followed: nothing is read from it for
    // this one and nothing of this one is moved into it.
    if (await nameTakenOver(env, repo, seen)) return null;
    // Asked by a name GitHub only redirects, or by another spelling of the
    // name the things are under: they stay where they are filed.
    if (repo.toLowerCase() !== seen.name.toLowerCase() || rec.name.toLowerCase() === repo.toLowerCase()) return rec;
    // Asked by the repository's current name: bring what is stored along.
    // Not on remembered word, though: what was heard up to ten minutes ago
    // (or is still read from KV somewhere a minute after it was dropped) may
    // say "current" of a name the repository has just left. GitHub is asked
    // again, and unless it says the same the things stay where they are.
    const token = await installationToken(env, repo);
    const fresh = token ? await lookUpRepo(env, repo, token) : null;
    if (!fresh || fresh.id !== seen.id || fresh.name.toLowerCase() !== repo.toLowerCase()) return rec;
    return await beginMove(env, seen.id, rec, repo);
  } catch (err) {
    console.error('repo follow failed', String(err && err.message || err));
    return null;
  }
}

/**
 * Turn a repository over to the name it has now. One write says both things
 * at once: its things are filed under `to` from here on, and what is under
 * its earlier names is still to come. Nothing is copied before that is on
 * record, so wherever this stops, every reader knows to look in both places
 * and the move is picked up again (moveStep). The people list is one key and
 * comes along here; the rest follows in bounded steps.
 */
async function beginMove(env, id, rec, to) {
  const from = [...new Set([...movingFrom(rec), rec.name])].filter(n => n !== to);
  const next = { id, name: to, was: rec.name, at: Date.now(), from };
  await env.KILN.put(`rid:${id}`, JSON.stringify(next));
  await env.KILN.put(`rmove:${id}`, JSON.stringify({ id, to, at: next.at, done: {} }));
  await noteCronWork(env, next.at);
  await env.KILN.put(`rname:${to.toLowerCase()}`, JSON.stringify({ id, at: next.at }));
  for (const name of from) {
    // The old name stays on record as this repository: that is what answers a
    // site still using it, and what keeps the name from anyone else until
    // everything under it has left.
    const key = `rname:${name.toLowerCase()}`;
    if (!(await env.KILN.get(key))) await env.KILN.put(key, JSON.stringify({ id, at: next.at }));
    // What was last heard about it may say it is the current name: forget
    // that, so nothing is moved back on stale word.
    if (name.toLowerCase() !== to.toLowerCase()) await env.KILN.delete(`rsee:${name.toLowerCase()}`);
  }
  await movePeople(env.KILN, from, to);
  if (env.kiln_cloud) {
    for (const name of from) {
      try { await env.kiln_cloud.prepare('UPDATE sites SET repo = ? WHERE lower(repo) = lower(?)').bind(to, name).run(); } catch { /* the registration is corrected by hand */ }
    }
  }
  console.log(`repo followed: ${rec.name} is now ${to} (id ${id}); what is stored under ${from.join(', ')} follows`);
  return next;
}

/**
 * A repository followed by the release before this one has only its people
 * under its new name. What it left under the name before (`was`) follows
 * now, unless that name has since become another repository's: then what is
 * under it is not this repository's to take. Decided once, and written down.
 */
async function adoptLeftBehind(env, rec) {
  if (typeof rec.was !== 'string' || rec.was === rec.name || Array.isArray(rec.from) || rec.moved || !Number.isInteger(rec.id)) return rec;
  try {
    const key = `rname:${rec.was.toLowerCase()}`;
    const named = await env.KILN.get(key, 'json');
    const ours = !named || named.id === rec.id;
    const next = ours ? { ...rec, from: [rec.was] } : { ...rec, moved: Date.now() };
    await env.KILN.put(`rid:${rec.id}`, JSON.stringify(next));
    if (ours) {
      if (!named) await env.KILN.put(key, JSON.stringify({ id: rec.id, at: Date.now() }));
      await env.KILN.put(`rmove:${rec.id}`, JSON.stringify({ id: rec.id, to: rec.name, at: Date.now(), done: {} }));
      await noteCronWork(env, Date.now());
    }
    return next;
  } catch { return rec; }
}

/**
 * Where a repository's stored things are, for a request made under `repo`:
 *   home    the name they are filed under; whatever is written goes there
 *   names   every name to read from, home first. More than one only while a
 *           move after a rename or a transfer is unfinished.
 * Answered from the worker's own records: two KV reads for a repository that
 * never changed its name, and GitHub is asked (followRepo) only when the
 * records say this name's repository files its things under another one.
 * While a move is unfinished, a request also does one bounded step of it
 * (moveStep) unless `step` is false. Never throws: with no record, or with
 * trouble, a name is simply its own shelf, as it always was.
 */
async function shelf(env, repo, { step = true } = {}) {
  const plain = { home: repo, names: [repo] };
  try {
    if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo || ''))) return plain;
    const named = await env.KILN.get(`rname:${repo.toLowerCase()}`, 'json');
    if (!named || !Number.isInteger(named.id)) return plain;
    let rec = await env.KILN.get(`rid:${named.id}`, 'json');
    if (!rec || typeof rec.name !== 'string') return plain;
    if (rec.name !== repo) {
      rec = await followRepo(env, repo);
      if (!rec) return plain;
    }
    rec = await adoptLeftBehind(env, rec);
    const from = movingFrom(rec);
    if (from.length && step) await moveStep(env, Number.isInteger(rec.id) ? rec.id : named.id, MOVE_OPS_PER_REQUEST);
    return { home: rec.name, names: [rec.name, ...from] };
  } catch { return plain; }
}

/** By the worker's own records, are two names the same repository? KV only: GitHub is not asked. */
async function sameOnRecord(env, a, b) {
  if (a === b) return true;
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  try {
    const [x, y] = await Promise.all([a, b].map(n => env.KILN.get(`rname:${n.toLowerCase()}`, 'json')));
    return !!x && !!y && Number.isInteger(x.id) && x.id === y.id;
  } catch { return false; }
}

/**
 * The one rule about a name that may have changed hands, for whatever
 * reaches a repository by a stored name: whoever answers to the name now
 * must be the repository the thing was made for.
 *
 *   id     the repository it was made for: the id it carries (`madeFor`),
 *          or, when it carries none, the id on record for the name
 *   seen   GitHub's answer for the name, remembered for ten minutes
 *   other  true only when both are known and they are different repositories
 *
 * A name with no id on record is used as it always was, and GitHub is not
 * asked about it. A name GitHub cannot be asked about is not `other` either.
 * Throws when storage or GitHub does: the caller decides what that means.
 */
async function whoAnswers(env, name, madeFor) {
  let id = Number.isInteger(madeFor) ? madeFor : null;
  if (id === null) {
    const named = await env.KILN.get(`rname:${String(name).toLowerCase()}`, 'json');
    if (named && Number.isInteger(named.id)) id = named.id;
  }
  if (id === null) return { id, seen: null, other: false };
  const seen = await repoIdentity(env, name);
  return { id, seen, other: !!seen && seen.id !== id };
}

// ─── A session or a token is for one repository ──────────────────────────────
// An editor session and an API token reach their repository by a name, and a
// name can change hands: a site that never corrected its config after a
// rename, whose old name another repository then takes, would send its
// editors' and its scripts' commits there. So an editor session, a member's
// sign-in and an API token carry the id of the repository they were made for
// (`rid`), and each use asks the question the cron asks before a scheduled
// publish (whoAnswers): is whoever answers to this name now that repository?
//
//   · On the usual path that is one more KV read, of the ten-minute `rsee:`
//     answer. GitHub is asked once when that has run out, not per request.
//   · An editor session made before ids were carried is held to the id on
//     record for its name, which is the cron's rule exactly, and costs one
//     read more. It is never rewritten to add the id: a rewrite could bring
//     back a session that taking someone off the list is ending at that
//     moment. It carries one from the person's next sign-in.
//   · A member's sign-in or a token from before takes that id the first time
//     it is used (stillItsRepo), rewritten in place as a move rewrites them.
//     For a sign-in that is harmless: the people list is asked again at every
//     check. A token cannot be ended instead: only its holder has it.
//   · One whose name answers as another repository is refused, not removed:
//     it is good again once the site says where the repository went.

/**
 * The id of the repository whose things are filed under `name`, by the
 * worker's own record of the name: what a new session, sign-in or token is
 * made for. Not whatever GitHub says the name is today: a name can be held
 * for the repository that had it before (admitRepo), and someone on that
 * repository's list is signed in to that repository. A name the worker has
 * never met is looked up once, which puts it on record. null when there is
 * nothing to go by; never throws.
 */
async function idOnRecord(env, name) {
  try {
    const key = `rname:${String(name).toLowerCase()}`;
    let named = await env.KILN.get(key, 'json');
    if (!named) {
      await repoIdentity(env, name);
      named = await env.KILN.get(key, 'json');
    }
    return named && Number.isInteger(named.id) ? named.id : null;
  } catch { return null; }
}

/**
 * whoAnswers, for a request about to use a session under `name`: true when
 * the name is known to answer as another repository than the one the session
 * was made for. Not being able to read the records, or to ask GitHub, is not
 * knowing: the request then goes on as it did before ids were carried, so a
 * storage hiccup signs nobody out and stops no token.
 */
async function answersAsAnother(env, name, madeFor) {
  try { return (await whoAnswersSoon(env, name, madeFor)).other; }
  catch { return false; }
}

// How long a request waits to learn who a name is before it goes on without
// knowing. Comments, presence and a members gate's check ask GitHub for
// nothing else, and must not hang on the day it does not answer (a members
// gate gives the worker five seconds).
const ASK_WAIT_MS = 2500;

/** whoAnswers, given up on after ASK_WAIT_MS: it then throws, as for any other trouble. */
async function whoAnswersSoon(env, name, madeFor) {
  let timer;
  try {
    return await Promise.race([
      whoAnswers(env, name, madeFor),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer in time about who a name is')), ASK_WAIT_MS); }),
    ]);
  } finally { clearTimeout(timer); }
}

/**
 * The same question for a record that may take its id here: `record`, stored
 * under `key`, names its repository in `repo`. False only when that name is
 * known to answer as another repository. A record from before ids were
 * carried takes the id on record for its name the first time it is used,
 * whatever the answer, and carries it from then on.
 */
async function stillItsRepo(env, key, record) {
  let who;
  try { who = await whoAnswersSoon(env, record.repo, record.rid); } catch { return true; }
  if (!Number.isInteger(record.rid) && who.id !== null) await takeId(env, key, record.repo, who.id);
  return !who.other;
}

/**
 * Write a repository's id into a stored record that has none, in place and
 * with the expiry it had (as a move rewrites it). It looks again first: only
 * a record that is still there, still without an id and still under the same
 * name is written, so one that was removed or moved a moment ago is left
 * alone. Never throws: what is not written now is written at the next use.
 */
async function takeId(env, key, repo, id) {
  try {
    const [listed] = (await env.KILN.list({ prefix: key, limit: 1 })).keys;
    if (!listed || listed.name !== key) return;
    const keep = keepExpiry(listed);
    if (keep === null) return;
    const now = await env.KILN.get(key, 'json');
    if (!now || Number.isInteger(now.rid) || now.repo !== repo) return;
    await env.KILN.put(key, JSON.stringify({ ...now, rid: id }), keep);
  } catch { /* storage trouble: next time */ }
}

// What a refused session is told. The status and `error` are those of a
// session that has ended, which every editor already knows; the rest is for
// whoever reads the answer.
const SESSION_REPO_CHANGED = 'This sign-in was made for a different repository than the one that now answers to the name this site uses, so nothing was read or changed. The site owner can run kiln doctor: it says what to correct.';
function sessionRepoChanged() {
  return json({ error: 'session expired', code: 'repo_changed', message: SESSION_REPO_CHANGED }, 401);
}

/**
 * The entries of one kind (comment threads, suggestions) a repository has,
 * over every name they may be filed under. Old names are listed first and
 * the home name last, so an entry that moves while this runs is still met;
 * one that is under both for a moment (copied, not yet removed) counts once,
 * as its copy under the home name. At most `max` entries.
 */
async function shelfEntries(env, names, prefixOf, max) {
  const home = prefixOf(names[0]);
  const at = new Map();   // the part of a key after its prefix → the key to read, and whether it goes by itself one day
  let truncated = false;
  for (const name of [...names.slice(1), names[0]]) {
    const prefix = prefixOf(name);
    let cursor;
    do {
      const batch = await env.KILN.list({ prefix, cursor });
      for (const k of batch.keys) {
        const rest = k.name.slice(prefix.length);
        if (!at.has(rest) && at.size >= max) { truncated = true; break; }
        at.set(rest, { key: k.name, ends: !!k.expiration || !!k.metadata?.decided, decided: !!k.metadata?.decided });
      }
      cursor = truncated || batch.list_complete ? null : batch.cursor;
    } while (cursor);
    if (truncated) break;
  }
  return { entries: [...at].map(([rest, { key, ends, decided }]) => ({ key, home: home + rest, ends, decided })), truncated };
}

/** Read one such entry. If it moved between the listing and now, it is under the home name. */
async function shelfRead(env, entry) {
  const v = await env.KILN.get(entry.key, 'json');
  return v || entry.key === entry.home ? v : env.KILN.get(entry.home, 'json');
}

/**
 * Find one entry that is about to be changed, under whichever name it is
 * filed. Returns { value, save } or null. save() writes it under the home
 * name and only then removes a copy an unfinished move had not got to, so
 * the change is never under the old name alone.
 */
async function shelfFind(env, names, keyOf) {
  const home = keyOf(names[0]);
  let value = null, old = null;
  for (const name of names.slice(1)) {
    const key = keyOf(name);
    const v = await env.KILN.get(key, 'json');
    if (v) { value = v; old = key; break; }
  }
  // Looked at last, so an entry moved a moment ago is not missed; and when
  // it is under both names, the copy under the home name is the newer one.
  const current = await env.KILN.get(home, 'json');
  if (current) value = current;
  if (!value) return null;
  return {
    value,
    save: async (next, opts) => {
      await env.KILN.put(home, JSON.stringify(next), opts);
      if (old) await env.KILN.delete(old);
    },
  };
}

// ─── Moving what a repository stores to its new name ─────────────────────────
// A site can hold hundreds of comment threads, and a request may only make so
// many KV operations, so a move is done in steps. Each step is bounded:
//
//   MOVE_OPS_PER_REQUEST   KV operations a request spends on an unfinished
//                          move (about a dozen comment threads)
//   MOVE_OPS_PER_CRON      the same for one cron run, which is what finishes
//                          a move nobody is making requests for
//
// What makes it safe to stop anywhere:
//   · `rid:<id>.from` names the old names until the move is done, and every
//     reader looks under them as well as under the new one (shelf);
//   · a thread or a suggestion is copied to its new key BEFORE its old key
//     is removed, and never over a copy that is already there (that copy has
//     been written to since);
//   · tokens and member sign-ins are rewritten in place, one write each;
//   · editor sign-ins under the old name are ended: an editor signs in again
//     and gets a session filed under the new one;
//   · scheduled publishes are rewritten by the cron pass that publishes them
//     (runDueSchedules), not here, so one cannot be moved by a request while
//     the cron is publishing it. Only where no cron has done it within the
//     hour (a worker set up without the cron trigger) does a step do it;
//   · the move is done only when every old name is seen empty, and then
//     `from` and `rmove:<id>` go.

const MOVE_OPS_PER_REQUEST = 60;
const MOVE_OPS_PER_CRON = 400;
// How long a move waits for the cron to file its scheduled publishes (the
// cron runs every five minutes) before a step does it instead.
const MOVE_SCHED_WAIT_MS = 60 * 60 * 1000;
// What a step may spend outside its copying: reading the two records, the
// people list, and writing down where it got to.
const MOVE_OVERHEAD = 12;
// How long a KV listing may go on leaving out a key that was just written: a
// list is cached where it is asked, and can be a minute behind. A scheduled
// publish written seconds before a rename may be missing from every listing
// made in the first minute of the move, so neither the empty-listing shortcut
// in moveStep nor the cron pass in runDueSchedules calls a move's schedules
// filed until its listings are this far past the moment the move began.
// (Without this a post scheduled just before a rename stayed under the old
// name once the move was done: not listed, and not cancellable, under the new.)
const MOVE_LIST_LAG_MS = 2 * 60 * 1000;

/** The two bounds, for the tests. */
function moveBounds() {
  return { request: MOVE_OPS_PER_REQUEST, cron: MOVE_OPS_PER_CRON };
}

/** KV with a count of the operations made through it. */
function metered(kv) {
  const m = { ops: 0 };
  for (const op of ['get', 'put', 'delete', 'list']) m[op] = (...args) => { m.ops++; return kv[op](...args); };
  return m;
}

/** KV options that keep a rewritten key's expiry as it was. null: it is about to expire, so it is left to (KV refuses so short a life). */
function keepExpiry(key) {
  if (!key.expiration) return undefined;
  return key.expiration - Math.floor(Date.now() / 1000) < 90 ? null : { expiration: key.expiration };
}

/** The people list: one key. Copied first, removed after; a list already under the new name is the one that counts. */
async function movePeople(kv, from, to) {
  for (const name of from) {
    const list = await kv.get(`people:${name}`);
    if (list === null) continue;
    if ((await kv.get(`people:${to}`)) === null) await kv.put(`people:${to}`, list);
    await kv.delete(`people:${name}`);
  }
}

/** Move the keys under one prefix to another, as many as `cap` allows. True once the old prefix is seen empty. */
async function movePrefix(kv, fromPrefix, toPrefix, cap) {
  for (;;) {
    const room = Math.floor((cap - kv.ops - 1) / 4);
    if (room < 1) return false;
    const page = await kv.list({ prefix: fromPrefix, limit: Math.min(room, 250) });
    if (!page.keys.length) return true;
    for (const k of page.keys) {
      const dst = toPrefix + k.name.slice(fromPrefix.length);
      const value = await kv.get(k.name);
      const keep = keepExpiry(k);
      if (value !== null && keep !== null && (await kv.get(dst)) === null) await kv.put(dst, value, { ...keep, ...(k.metadata && { metadata: k.metadata }) });
      await kv.delete(k.name);
    }
  }
}

/**
 * One pass over every record of a kind that names its repository in its
 * value (`atok`, `msess`, `esess`, `sched`), as far as `cap` allows: those naming an
 * old name are rewritten to the new one, or, for editor sign-ins, ended.
 * Returns { done } or { done: false, cursor } to carry on from.
 */
async function moveNamed(kv, kind, old, to, cursor, cap) {
  for (;;) {
    const room = Math.floor((cap - kv.ops - 1) / 2);
    if (room < 1) return { done: false, cursor };
    let page;
    try { page = await kv.list({ prefix: `${kind}:`, limit: Math.min(room, 1000), ...(cursor ? { cursor } : {}) }); }
    catch (err) {
      if (!cursor) throw err;
      cursor = undefined;   // a place that is no longer good: the pass starts over, and what it already did stays done
      continue;
    }
    for (const k of page.keys) {
      if (typeof k.metadata?.repo === 'string' && !old.has(k.metadata.repo)) continue;   // said beside it (tokens, schedules)
      const v = await kv.get(k.name, 'json');
      if (!v || !old.has(v.repo)) continue;
      if (kind === 'esess') { await kv.delete(k.name); continue; }
      const keep = keepExpiry(k);
      if (keep !== null) await kv.put(k.name, JSON.stringify({ ...v, repo: to }), { ...keep, ...(kind === 'atok' || k.metadata ? { metadata: { ...k.metadata, repo: to } } : {}) });
    }
    if (page.list_complete || !page.cursor) return { done: true };
    cursor = page.cursor;
  }
}

/**
 * One bounded step of a repository's move to its new name. Spends at most
 * `budget` KV operations and returns how many it spent. Never throws: a step
 * that fails part way has lost nothing (see the notes above) and the next
 * one starts from what is actually there.
 */
async function moveStep(env, id, budget) {
  const kv = metered(env.KILN);
  try {
    const rec = await kv.get(`rid:${id}`, 'json');
    const from = movingFrom(rec);
    if (!from.length) { await kv.delete(`rmove:${id}`); return kv.ops; }
    const to = rec.name;
    const kept = await kv.get(`rmove:${id}`, 'json');
    const mv = kept && kept.to === to && kept.done && typeof kept.done === 'object' ? kept : { id, to, at: Date.now(), done: {} };
    const before = JSON.stringify(kept);
    const cap = budget - MOVE_OVERHEAD;

    await movePeople(kv, from, to);
    let empty = true;
    for (const name of from) {
      for (const kind of ['cmt', 'sug']) {
        if (!(await movePrefix(kv, `${kind}:${name}:`, `${kind}:${to}:`, cap))) empty = false;
      }
    }
    const old = new Set(from);
    // Scheduled publishes are filed under the new name by the cron pass that
    // publishes them. With none stored there is nothing for it to do; and if
    // an hour has gone by without it, no cron is running and a step does it.
    // "None stored" is believed only once a listing can show every key written
    // before the move began (MOVE_LIST_LAG_MS).
    const listed = Date.now() - (Number(mv.at) || 0) > MOVE_LIST_LAG_MS;
    if (!mv.done.sched && listed && !(await anyKey(kv, 'sched:'))) mv.done.sched = true;
    const overdue = Date.now() - (Number(mv.at) || 0) > MOVE_SCHED_WAIT_MS;
    for (const kind of ['atok', 'msess', 'esess', ...(overdue ? ['sched'] : [])]) {
      if (mv.done[kind]) continue;
      const pass = await moveNamed(kv, kind, old, to, mv.cursor && mv.cursor[kind], cap);
      const cursor = { ...(mv.cursor || {}) };
      delete cursor[kind];
      if (pass.done) mv.done[kind] = true;
      else if (pass.cursor) cursor[kind] = pass.cursor;
      if (Object.keys(cursor).length) mv.cursor = cursor; else delete mv.cursor;
    }

    if (empty && ['atok', 'msess', 'esess', 'sched'].every(kind => mv.done[kind])) {
      // Unless the repository was turned over to yet another name meanwhile.
      const now = await kv.get(`rid:${id}`, 'json');
      if (now && now.name === to && now.at === rec.at) {
        const { from: _brought, ...settled } = now;
        await kv.put(`rid:${id}`, JSON.stringify({ ...settled, moved: Date.now() }));
        await kv.delete(`rmove:${id}`);
        console.log(`repo move finished: everything stored for ${from.join(', ')} is under ${to} (id ${id})`);
      }
    } else if (JSON.stringify(mv) !== before) {
      await kv.put(`rmove:${id}`, JSON.stringify(mv));
    }
  } catch (err) {
    console.error('repo move step failed', String(err && err.message || err));
  }
  return kv.ops;
}

/**
 * A site whose files Kiln kept has moved to a repository of its owner's
 * (own-move.js): another repository, so no rename carries what is stored for
 * the old one. Its suggestions, comments, API tokens and scheduled publishes
 * are filed under the new one here, once. Left where they were, a token's
 * edits and a scheduled post would go to files nobody publishes any more, and
 * nobody would see it. True when all of it came along; run again, it goes on
 * from what is still there. `was`: the branch that was live in the old one. A
 * publish scheduled for another branch keeps it, so it never goes live by moving.
 */
async function carryOver(env, from, { to, branch, was }) {
  const kv = metered(env.KILN);
  let all = true;
  for (const kind of ['atok', 'sched']) {
    let cursor;
    do {
      const page = await kv.list({ prefix: `${kind}:`, cursor });
      for (const k of page.keys) {
        if (k.metadata?.repo && k.metadata.repo !== from) continue;
        const v = await kv.get(k.name, 'json');
        if (!v || v.repo !== from) continue;
        const keep = keepExpiry(k);
        if (keep === null) continue;
        // `rid` is the old repository's, and `kept` says that Kiln keeps the files: neither is so any more.
        const { rid: _rid, kept: _kept, ...rest } = v;
        await kv.put(k.name, JSON.stringify({ ...rest, repo: to, ...(kind === 'sched' && branch && (!v.branch || v.branch === was) ? { branch } : {}) }), { ...keep, ...(k.metadata ? { metadata: { ...k.metadata, repo: to } } : {}) });
      }
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
  }
  for (const kind of ['sug', 'cmt']) {
    if (!(await movePrefix(kv, `${kind}:${from}:`, `${kind}:${to}:`, kv.ops + CARRY_OPS))) all = false;
  }
  if (all) await kv.delete(`carry:${from}`);
  return all;
}

/**
 * The cron's share: what an answer cut off half way, or a site with a great
 * deal waiting on it, left behind. The move writes `carry:<old name>` before
 * the site's row changes, and carryOver removes it when all has come along.
 */
async function continueCarries(env) {
  const page = await env.KILN.list({ prefix: 'carry:', limit: 5 });
  for (const k of page.keys) {
    const from = k.name.slice('carry:'.length), c = await env.KILN.get(k.name, 'json');
    if (!c) continue;
    // The row is what says that the site moved. A move that stopped before that has nothing to carry.
    if (await env.kiln_cloud.prepare("SELECT 1 FROM sites WHERE repo = ? AND kept = 0 AND move_state = 'done'").bind(c.to).first()) await carryOver(env, from, c);
    else if (Date.now() - c.at > 24 * 3600 * 1000) await env.KILN.delete(k.name);
  }
  return page.keys.length;
}
const CARRY_OPS = 400;   // KV operations for each: about a hundred suggestions, and a hundred comment threads

/** The cron's share: carry every unfinished move one step further, within one run's budget. Answers how many it found. */
async function continueMoves(env) {
  let left = MOVE_OPS_PER_CRON;
  const page = await env.KILN.list({ prefix: 'rmove:', limit: 25 });
  for (const k of page.keys) {
    if (left <= MOVE_OVERHEAD) break;
    const id = Number(k.name.slice('rmove:'.length));
    if (!Number.isInteger(id)) { await env.KILN.delete(k.name); continue; }
    left -= await moveStep(env, id, left);
  }
  return page.keys.length;   // moves under way when the run began (cron:next)
}

/** Old name → { id, to } for every repository whose things are on the move. */
async function movesUnderWay(env) {
  const moving = new Map();
  const page = await env.KILN.list({ prefix: 'rmove:', limit: 25 });
  for (const k of page.keys) {
    const id = Number(k.name.slice('rmove:'.length));
    const rec = Number.isInteger(id) ? await env.KILN.get(`rid:${id}`, 'json') : null;
    for (const name of movingFrom(rec)) moving.set(name, { id, to: rec.name });
  }
  return moving;
}

/** Are two names the same repository? Same spelling, or the same id by the worker's records or GitHub's answer. */
async function sameRepository(env, a, b) {
  if (a === b) return true;
  try {
    const [x, y] = [await repoIdentity(env, a), await repoIdentity(env, b)];
    return !!x && !!y && x.id === y.id;
  } catch { return false; }
}

/** What `kiln doctor` is told about a name: { renamed, reused }, or {} when GitHub cannot be asked. */
async function repoStanding(env, repo) {
  try {
    const seen = await repoIdentity(env, repo);
    if (!seen) return {};
    return { renamed: seen.name.toLowerCase() !== repo.toLowerCase(), reused: await nameTakenOver(env, repo, seen) };
  } catch { return {}; }
}

// ─── GitHub App JWT (RS256 via WebCrypto) ────────────────────────────────────

async function appJwt(creds) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: creds.app_id }));
  const key = await crypto.subtle.importKey(
    'pkcs8', b64ToBuf(creds.pk8),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(sig)}`;
}

/** GitHub manifests return PKCS#1 PEM; WebCrypto wants PKCS#8 DER. Wrap it. */
function pkcs1PemToPkcs8Der(pem) {
  const b64 = pem.replace(/-----(BEGIN|END) RSA PRIVATE KEY-----/g, '').replace(/\s/g, '');
  const pkcs1 = new Uint8Array(b64ToBuf(b64));
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const rsaAlgId = Uint8Array.of(0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00);
  const octet = derWrap(0x04, pkcs1);
  return derWrap(0x30, concatBytes(version, rsaAlgId, octet));
}

function derWrap(tag, content) {
  let len;
  if (content.length < 128) len = Uint8Array.of(content.length);
  else {
    const bytes = [];
    let n = content.length;
    while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
    len = Uint8Array.of(0x80 | bytes.length, ...bytes);
  }
  return concatBytes(Uint8Array.of(tag), len, content);
}

function concatBytes(...arrs) {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of arrs) { out.set(a, off); off += a.length; }
  return out;
}

function b64url(input) {
  const b = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  return bufToB64(b).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

// ─── Tiny HTML chrome for setup pages ────────────────────────────────────────

function esc(s) {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** What a page of the service may use: its own styles, letters and K, and no script from anywhere. */
const PAGE_RULES = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; frame-ancestors 'none'";

/** A page of the service itself (page-look.js); `look` is what lookPage takes. */
function html(body, status = 200, look = {}) {
  return new Response(lookPage(body, look), { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_RULES } });
}
