/**
 * kiln-editor — loaded only for authenticated admins and invited editors.
 *
 * Admin mode:  the site owner. With an owner session (kiln_admin.session) the
 *              GitHub token stays on the worker and every call goes through
 *              its /gh/* proxy, as an invited editor's do. The old way, kept
 *              for workers that keep no owner sessions: a GitHub App user
 *              token in this browser, browser → api.github.com directly.
 * Editor mode: invited-editor (Google) session, browser → kiln-auth worker /gh/* proxy
 *              (the worker holds the installation token; no GitHub account needed).
 *
 * The page's HTML file in the repo is the source of truth. Edits are spliced
 * into the raw file at parse5 source offsets and committed; the host rebuilds.
 */

import DOMPurify from 'dompurify';
import { indexHtml, applyEdits, wordsUnder, attrNameAllowed, pageFileCandidates, editHead, readHead, hidesPage, readValues, findNthTag, annotateNthTag, appendIntoNthTag, insertAfterNthTag, removeAnnotations, removeKilnSection, replaceKilnForm, removeKilnForm, kilnFormNeverClosed, formSign, oldFormSwap, replaceOldForm, oldFormAfter, safeStyle } from '../engine.js';
import { FORM_TYPES, FORM_TEMPLATES, fromTemplate, formForService, formProblem, formHtml as kilnFormHtml, formSection, buttonTextOf, buttonLookOf, pageHasForm, offFormsOn, formsBroughtBack, formIsBehind, FORM_LOOK_CSS } from './forms-panel.js';
import { sendButton, measureButton, measureBare, lookStyle, isClear } from './button-look.js';
import { readOldForm, wordsKept, oldFormLine, MAKE_IT_WORK, leftOutLine } from './old-form.js';
import {
  makeGh, getFile, resolvePageFile, editFile, putFile, putBinaryFile, commitFiles, commitFresh, deployStory, branchHead,
  patient, WAITS,
} from '../github.js';
import { publishSet, setStepText, setConflictText, SET_FILES_MAX } from './publish-set.js';
import { waitingPages, dropPage, keptFor, wayNow, wayOffered, setWay, WAYS, togetherLabel, leaveIsSafe, backLine, NO_ROOM_TEXT, wayShowsWaiting, showWaitingLater, waitingLaterOpens } from './waiting.js';
import { EDITOR_SET_PAGES_MAX, waitingItemLabel, editedAgo, setLabel, dropPageCopy, HELD_TEXT, PICTURE_GONE_TEXT, OWN_PUBLISH_TEXT, editorLimitText, firstPagesLabel,
  overText, blockedText, setDoneText, holdBack, withoutKeys, copyPath, canJoinSet, firstPages, sentKeys, OTHER_TAB_TEXT, noticeValues, otherTabClears, setSeen,
  setDeployName, setGoingLine, SET_DONE_STAYS, setTheirsOrMine, setClears, setDropped, sharedOverText, sharedPagePaths } from './set-sheet.js';
import { SOURCE_ATTR, parseSourceRef, safeSourcePath } from '../adapters/pointer.js';
import { uploadProblem, fileRefusalText, UPLOAD_MAX_BYTES, FILE_MESSAGES } from '../file-policy.js';
import { generatorSignals } from '../adapters/detect.js';
import { isWordsFile, placeName } from '../adapters/words-file.js';
import { ATTRS_ATTR, placeKind } from '../adapters/app-address.js';
import { drawnByReact, reactReady, reactHas, drawnWords, pressable, onIconBeside, press, NOT_IN_APPS, PUT_TOGETHER, PIECES_ATTR, INSIDE_ATTR, wrapPieces, wrapInside, insideGone, isPiece, settlePiece, keepEdges } from './react-page.js';
import { appPlaces, kindOfPlace, placeSays, sheetParts } from './react-attrs.js';
import { lookLive, savedStands, firstWords, keepWords, keepSaved, standsAt, readScripts, scriptsNow, ownHosting, appStanding, appSays, nextLook, APP_WATCH_MS, APP_KEPT_MS } from './react-live.js';
import {
  scanSourceRefs, groupSourceEdits, matchAppliedRefs, matchSkippedRefs, resolveBuildState,
  revertRequest, parseSourceCapabilities, saveSummary, friendlyRef, STILL_BUILDING_COPY,
  sourceLabel, placeLabel, typedValue, keptText, typeHint, isBody, plainBody, lockReason, skipSentence, NOT_EMPTY, refusalSentence,
  readAs, changedRefs, theirsText, theirsOrMine, isMarkdownField, buildOutputCopy,
  SAVED_BUILDING_COPY, BUILD_FAILED_COPY, BUILD_WATCH_MS, buildRecord, buildStanding, resumePlan,
} from './source-fields.js';
import {
  prepare as richPrepare, plan as richPlan, prepSentence, planSentence, keepSentence, sheetWords, KEEP_ATTR,
} from './source-rich.js';
import { pictureTarget, inlinePicture, pictureName, addressValue, placeSentence } from './source-media.js';
import { collectionsOn, entryFileName, entryOrder, entryForm, entryValues, cannotSentence, draftRule, isDraft, orderRule, moveEntry, versionWords } from './source-entries.js';
import { pictureValue, pictureFileName } from '../adapters/pictures.js';
import { fieldSchema, valueProblem, problemSentence, readSchemaDoc } from './source-schema.js';
import { initPalette, openPalette, forgetPages } from './palette.js';
import { builtPages, linkBook } from './site-pages.js';
import { besideAppDialogs, quietPointer } from './app-dialog.js';
import { initSuggest, suggestChanges, sendSuggestion, suggestionsPanel, sharePreviewPanel, refreshSuggestBadge, mySuggestionsPanel, startSuggestSigns } from './suggest.js';
import { peopleOnline, onlineLabel, leaveBody, tellLeft } from './online.js';
import { MY_TITLE, DOT_TITLE } from './my-suggestions.js';
import { initTheme, openThemePanel } from './theme.js';
import { NOTICE_CSS, initNotice, offersNotice, openNoticePanel } from './notice-panel.js';
import { keepNotice } from '../site-notice.js';
import { openAsked } from './open-asked.js';
import { initComments, openComments, commentsTick, resumeComment, typedComment } from './comments.js';
import { initAssist, openAssistMenu, assistAltText, draftFill } from './assist.js';
import { initBlocks } from './blocks.js';
import { widest } from '../srcset.js';
import { CROP_CSS, askCrop, canCrop, cutOut, cutsOff, placeShape } from './crop-picture.js';
import { ICON_CSS, iconFiles, iconHtml, iconSaved, iconStep, saveIconEverywhere, showIcon } from './site-icon-panel.js';
import { LOOK_CSS, SHARED, drawLook, wholeAddress, lookHtml, sharedFile, titleBeside } from './page-look.js';
import { FRAMES_CSS, addFrame, changeFrame, frameRow, initFrames } from './video-map.js';
import { publishLabel, editCommitMessage, setCommitMessage, setCommitLine, goingLiveLabel, TAKES, sayLonger, initGuide, guideSync, guidePublished, guideUndone, guideWaiting, START_URL, START_LABEL } from './firstrun.js';
import { revertPublish, publishRecord, restage } from './undo-publish.js';
import { phoneLook, saysTrouble, drawnPage } from './phone-look.js';
import { withAlt, withoutLink, withHref, meantPage, meantPart } from './warning-fixes.js';
import { BUILD_FAILED_LINE, buildFailedCopy, causeOf, takeBack as takeChangeBack, TAKEN_BACK, TAKEN_BACK_CHANGED, TAKEN_BACK_MANY } from './build-failed.js';
import { latestStamp, isStale, UPDATE_COMMAND } from './update-check.js';
import { hasGrant, offersMakeEditable, helpUrl, startLine, offersMenu, offersNewPage } from './grants.js';
import { limitsSaid, nothingToChange } from './your-pages.js';
import { addedSectionLine, scheduleHow, scheduledWhen } from './said-plainly.js';
import { scheduleItem, scheduledRow, mergeScheduled, keepRecent, readRecent, cancelQuestion, cancelledLine, scheduledLine, LIST_TITLE, NOTHING_SCHEDULED, PUBLISH_FIRST, CANCEL_YES, CANCEL_NO, canWaitUntil, PICK_A_TIME } from './scheduled-changes.js';
import { writtenIn, daySaid, showsHour } from './event-when.js';
import { makeSending, asksBeforeLeaving } from './sending.js';
import { findEverywhere, replaceEverywhere, changedSinceText, previewText, noMatchText, notSearchedText, replacedText } from './find-replace.js';
import { aiAfter, aiOffered, noAiKey } from './ai-offered.js';
import { DRAFT_BRANCH, draftSaveMessage, draftDeleteMessage, draftPublishedMessage, blobSha, draftOfPage, draftWords, draftOverDraft, DRAFT_DELETE_REFUSED } from './draft-state.js';
import { resumedNote, draftWasPublished, noteIsStale } from './resumed-draft.js';
import { keepFile, forgetFiles, keptFiles as keptFilesFor, filesToRestore, siteAddress, syncPlan } from './pending-files.js';
import { openImagePicker, chooseSiteImage, clearImageCache, imagePickerCss } from './image-picker.js';
import { openPublishSheet, openSetSheet, publishSheetCss, previewOff, setPreviewOff, noteMessage, listChanges, countChanges, plainText,
  imageSources, linkProblems, itemWarnings } from './publish-sheet.js';
import { draftRecord, besideOtherTabs, readDraft, draftHolds, TYPED, openBoxEdit, openListEdit, pageRecord, savedMore, copyIsMine, personMark, emptyPageClears } from './saved-edits.js';
import { priorFacts, carried, keepWaiting, factsSha, changedUnder, changedSinceLook, CHANGED_JUST_NOW, reviewed, comparedAs, partNamed, withAttrs } from './before.js';
import { TYPING_PAUSE, afterLastKey } from './typing-counts.js';
import { wayOf, onLoadFailure, endedNotice, notStartedNotice, signInUrl, readFailure, whatSurvives, publishEnded, publishRefused, publishTrouble, readRefused, editsAsText, backAfterSignIn } from './sign-in-ended.js';
import { makeAsk } from './worker-call.js';
import { writeBlocks, keepAside, forgetBlocks } from './keep-blocks.js';
import { noteList, noteCopy, fileTrue, noteInside, noteAs, beginInside, settleInside, insideAsFile, asFileHtml,
  beginOn, endOn, ownStyle, settleOn, showStyle } from './file-state.js';
import { writeInside, rememberInside } from './keep-inside.js';
import { keepLink, LINK_KEPT } from './keep-link.js';
import { readyPage, kilnFilesOn, missingWords, noPostList } from './new-page.js';
import { lookAtSite, hrefOf, leadsOn, offers, createNew, takeBack, refusedSitemap, inFolders, lineLabel, menuWords, menuTick, stillForMembers } from './new-from-site.js';
import { pageMoved, WRITE_HERE } from './page-from-page.js';
import { guardedNow, inMembersArea, isSignInPage } from '../members-area.js';
import { placeOf } from '../place.js';
import { pageAddress, plainAddress } from './page-address.js';
import { takeBase, readAttrs } from './baselines.js';
import { notDone, whyNot, said } from './plain-failure.js';
import { pictureNotAdded } from './picture-not-added.js';
import { saveMenuEverywhere, menuPages, menuStepText, MENU_SAME } from './menu-save.js';
import { menuLinks, rewriteMenu, placeForNew, placeInRows } from './menu-links.js';
import { withGoogle, settingsPlaces } from './settings-line.js';
import { restoreMessage, restoreSheetLine, pageRestoredLine, restoreNote, restoreStart, restoreHolds, restoreMark, readRestoreMark, differsFromNow, historyIntro,
  RESTORE_KEPT, RESTORE_NOTHING_SHOWN, RESTORE_DEPLOY_NAME, RESTORE_NOT_WHOLE, RESTORE_SUGGEST_NOTE, RESTORE_SUGGEST_NOTHING, RESTORE_UNDONE, RESTORE_NOT_READ,
  NOT_BROUGHT_BACK, DEMO_NOT_BROUGHT_BACK } from './restore-page.js';
import { discardLabel, discardQuestion, unpublishedHeading, restoredLine } from './edit-count.js';
import { plainName, readableName } from './names.js';
import { reachable, typing, isReachable, unreach, stripFocus, partLabel, lockedLabel, TOOL_NAMES, TOGGLES, arrowStep } from './keyboard.js';
import { linkDialogCopy, LINK_NEEDS_WORDS, LINK_IN_LINK, fullAddress } from './link-dialog.js';
import { stillThere, restLine, withLastLive, lineLeaves, LIVE_STAYS, LIVE_STAYS_PHONE, PUBLISHED_NOT_SEEN, PUBLISHED_NOT_WATCHED, SHARED_NOT_PUBLISHED } from './went-live.js';
import { listAsFile, ListLoss, LIST_NOT_WHOLE, LIST_NOT_WHOLE_DRAFT, plainPart, partAttr } from './list-as-file.js';
import { holdsBlocks, BLOCK_CMDS, NO_LIST_HERE, NO_FORMAT_HERE, NO_LIST_TITLE, holdsBlockMarkup, inlineHtml, isBlockTag } from './one-paragraph.js';
import { richHtml, headingsOf } from './paste-rich.js';
import { newWords, newDetails } from './new-words.js';
import { pressList, afterUndo, backspaceInList, endOf, holdsLoose, tidyTyped, newSteps } from './list-button.js';
import { copyOf, newWatch, noteBefore, noteInput, pressedLook, readableOn, withoutLooks } from './typed-looks.js';
import { notForText, showAsKept } from './looks.js';
import { askFirst, askWhich, tell, ownDialogCopy } from './own-dialogs.js';
import { offersWholePage, wholePagePass, wholePageWrite, wholePageCopy, wholePageMessage, servesMarks, wholePageNote, fileIsBehind,
  WHOLE_PAGE_NOTE, WHOLE_PAGE_BUTTON, WHOLE_PAGE_READING, WHOLE_PAGE_SAVING, WHOLE_PAGE_SAVED, WHOLE_PAGE_RELOAD, WHOLE_PAGE_NOT_DONE, WHOLE_PAGE_WHY } from './whole-page.js';
import { askStanding, planEndedNotice } from './plan-ended.js';
import { askDescription, LATER_WORDS, describeOwnCopy, DESCRIBE_BUTTON, describeHint, describedWords } from './describe-picture.js';
import { coverBottom, isUnder, isSiteBar } from './under-bar.js';
import { fabSpot, isHiddenBox } from './fab-place.js';
import { whereTo, coveredBy, nudge } from './in-view.js';
import { findTwin, notHereWords, setUpLine, onWords, linkLeaves, MAKE_LABEL } from './not-here.js';
import { missingEvent, missingPerson, scheduleTitle, pickBarWords, removedHold, PEOPLE_WORDS, tooBigForDemo, headingVars, ADDED_CSS } from './first-edits.js';
import { ownerWords } from './kept-words.js';
import { demoSays, demoShort, DEMO_DRAFT_SAVED, DEMO_HISTORY_EMPTY, DEMO_HISTORY_NOTE,
  historyEntry, withEntry, undoChanges, goBackChanges, partVersions, hasPublished, HISTORY_MAX, DEMO_HISTORY_CAP } from './tryout.js';
import { offersDeletedPages, deletedPagesPanel, bringPageBack, BACK_WITHIN, pageEvent, deletedPath, broughtBackPath, besideIt, NOT_BROUGHT_BACK_LEAD } from './deleted-pages.js';
import { linksOffered, deleteWithLinks } from './page-links.js';
import { siteCheckPanel } from './site-check.js';
import { sitemapAlong, sitemapWithout, saysOfItself } from './site-map.js';
import { addressRow, wireAddress, ADDRESS_CSS } from './move-panel.js';
import { pageItself } from './move-page.js';
import { offersWholeSite, wholeSitePanel, undoSiteBack, siteBackCopy, tookSiteBack, changeSaid, CANNOT } from './whole-site.js';
import { leadsAway, smallPages, FORWARDS_FILE, canForward, readsForwards, forwardChoices, forwardedByKiln, withoutForward } from './forwarding.js';
import { commitPager, movedIn, addPartRows, OLDER_LABEL, OLDER_LOADING, OLDER_FAILED, FIRST_OF_PAGE, FIRST_OF_PART } from './older-versions.js';

// Only settings a script wrote count: an element called KILN can stand in their place.
const cfg = {}.toString.call(window.KILN) === '[object Object]' ? window.KILN : {};
const mode = window.__KILN_MODE || 'admin';
const ADMIN_KEY = 'kiln_admin';
const EDITOR_KEY = 'kiln_editor';
const PAUSE_KEY = 'kiln_pause';
// Declared here (not beside the sandbox helpers below) so they are initialized
// before init() runs at module load — initSandbox reads them synchronously.
const SANDBOX_KEY = 'kiln_sandbox';
const SANDBOX_TTL = 24 * 3600 * 1000;
const SANDBOX_FULL = 'This browser has no room left for the demo. Drop a picture you have added, or press “Start over” to clear it.';
const UNDO_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M3 7v6h6"/><path d="M3.5 13a9 9 0 1 0 2.6-8.4L3 7"/></svg>';
// Phone-first chrome: ONE media query decides "phone" — shared verbatim by the
// CSS in injectStyles() and the few JS behavior forks (menu/toolbar positioning,
// FAB + toolbar dragging). Declared above the init() call because esbuild hoists
// const→var, so anything read during boot must already be initialized.
const MOBILE_MQ = '(max-width: 700px), (pointer: coarse) and (max-width: 820px)';
function isMobileEditor() { return window.matchMedia(MOBILE_MQ).matches; }
/** A screen that is touched, with no pointer to hover and most likely no keyboard. */
function isTouch() { return window.matchMedia('(hover: none)').matches; }
// True once the pencil and the status line exist (declared up here for the same reason).
let chromeDrawn = false;
// Settled once "Pick up where you left off?" has been answered or put away
// (at once when there is nothing to ask). A saved draft is offered after it,
// never over it: the second question used to take the first one's place, and
// the edits it was asking about were then lost with the next change.
let restoreAsked = Promise.resolve();
// Fields that already have their click handler. A list that is written again
// keeps the blocks it had (keep-blocks.js), and those must not get a second one.
const decorated = new WeakSet();
// Keys History is showing an earlier version of, not yet kept: the page is not their baseline.
const previewing = new Set();
// Try-out mode: this page had nothing stored when it opened, so there is nothing an earlier editor left to mend.
let sandboxWasEmpty = false;
// The status line's timer. Declared up here because the demo draws its first
// line while this module is still being read: declared further down, the
// timer of that first line was forgotten when the declaration was reached, and
// went off four seconds later on whatever line was showing by then. That is
// how "Removed. Undo" could vanish after a second or two.
let statusHideTimer = null;
// How many dialogs have been given a name to be read by (nameDialog); up here because a dialog can open while the editor starts.
let dialogNames = 0;
// A part from the content files: what its toolbar calls it, and why it cannot be changed (keyboard.js). Up here: a part can be locked while the editor starts.
const sourcePartNames = new WeakMap();
const sourceLockWhy = new WeakMap();
// The picture a key opened: its toolbar takes the keyboard when it appears (it may wait for the file to be read).
let keyOpened = null;
// How many lines the status line has shown: a timer that was set for one line
// leaves a later one alone.
let statusShown = 0;
let statusPlaced = false;   // the line follows the site's bars as the page scrolls, once it has been shown on a phone
// The line that says the sign-in has ended, with its way back in, once there
// is one (opts.signIn). Other news is still shown, and this line comes back
// after it: it is the one thing the person has to act on.
let signInLine = null;
// True once the person has pressed "Sign in again": the page is about to be left on purpose.
let leavingToSignIn = false;
// What a request found out about the sign-in, once one has found it ended; null until then.
let signInOver = null;
const BACK_KEY = 'kiln_signin_back';   // sessionStorage: this tab left through "Sign in again"
// The worker's /healthz answer, asked once per page (workerHealth). Up here: init() asks it while the editor starts.
let healthzAsk = null;

import { addedWords, clearPerson, seatOf, signInAddress } from './people-form.js';
import { SANITIZE, CONTAINER_SANITIZE, BLOCK_SANITIZE, OWN_SANITIZE, RESTORE_CHECK } from './sanitize.js';
import { standIn, isBox } from './own-parts.js';
import { nthLike } from './own-sections.js';

// Any anchor opening a new tab gets rel="noopener" so the opened page can't
// reach back through window.opener (reverse tabnabbing).
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('target') === '_blank') {
    const rel = (node.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
    if (!rel.includes('noopener')) rel.push('noopener');
    node.setAttribute('rel', rel.join(' '));
  }
});

const state = {
  gh: null,
  user: null,
  kept: false,           // the owner has no GitHub account: Kiln keeps the site's files (rememberKept, kept-words.js)
  page: null,            // { path, text, sha }
  fields: null,          // indexHtml() of page.text
  pending: new Map(),    // key → { html?, attrs?: {name: value} }
  scheduled: 0,               // how many scheduled changes there are for this site: the menu item's count (scheduled-changes.js)
  scheduledMine: new Set(),   // ids of the schedules this tab made: "by you", and the page still shows their words
  scheduledMade: [],          // those rows, shown until the service lists them (its list can lag a minute)
  scheduledGone: new Map(),   // id → when this tab cancelled it, left out for the same reason
  sending: makeSending(),     // saves and publishes on their way to the service: leaving the page meanwhile asks first (sending.js)
  active: null,
  // Binary uploads (images/docs) queued for the NEXT Publish, so nothing is
  // committed to the repo until you actually publish (Discard leaves no orphans).
  // repoPath → base64
  pendingBinaries: new Map(),
  // Structural changes from "Make things editable" (annotate/unannotate the HTML),
  // applied to the source at Publish time — so they're pending like everything else.
  // [{ op:'annotate', tag, nth, attrs } | { op:'remove', key }]
  pendingStructural: [],
  // Whether this site's owner may add and change forms: the service's word, in its /auth/session answer (`forms: true`,
  // worker/forms.js formsForOwner). While it is false the editor asks nothing about forms and shows nothing of them.
  formsOn: false,
  // A whole-page restore from History that was kept and waits for Publish
  // (restore-page.js): { sha, path, when, name, text, keys, removed }, or null.
  restoring: null,
  // What each field/container held before this session's unpublished changes,
  // as the page's file would hold it. Taken whenever the person begins to
  // change a part that has no change waiting (baselines.js), never only when
  // the editor starts: the page is still animating in then. Updated after each
  // publish. The undo stack uses these to put the DOM back when un-staging a
  // change. (NOT state.baseline — that is the publish-conflict snapshot set by
  // loadPageSource.)
  undoBase: new Map(),        // key → inner HTML as the file would hold it
  undoBaseAttrs: new Map(),   // key → { attrName: value }
  // Source mode (§4.3): fields whose value lives in a content FILE, not this
  // page's HTML. Keyed by the FULL data-kiln-source ref string. None of this is
  // touched unless the page actually carries [data-kiln-source] (§13).
  pendingSource: new Map(),   // ref → { value, type? } staged for /source/commit
  sourceFields: null,         // ref → { parsed, els: [Element] } from the boot scan
  sourceBase: new Map(),      // ref → pre-edit text (undo baseline; updated on publish)
  sourceTheirs: new Map(),    // ref → what the worker said the file holds, once the person chose their own words over it
  // What was being typed into a panel when a request found the sign-in ended,
  // while the person is being told: it goes into the saved copy with the edits
  // (saved-edits.js `typed`) and is put back after signing in again.
  typed: null,
};

// ─── Session undo/redo (⌘Z / ⌘⇧Z) ───────────────────────────────────────────
// Every staged change (text commit, block add/move/remove, image swap, restore
// from history) is one entry; undo un-stages it and puts the page back, redo
// re-applies. Typing INSIDE a field still uses the browser's native undo — this
// stack works at the "committed change" level, like Canva's.
const editHistory = { undo: [], redo: [] };
let undoBucket = null;   // when set, stagePending records into this composite entry
let openedWith = { loose: true, was: null, ...newWatch(), steps: newSteps() };   // the part being typed in: as it was opened (did it hold words in no paragraph? every look that is its own), what the person did since (typed-looks.js), and what the list buttons did (list-button.js)
let activeOriginalHtml = null;   // the currently-edited element's own pre-edit HTML, as the file would hold it (for Esc)

/** Group several stagePending calls into ONE undo entry (e.g. a multi-section restore). */
function undoGroup(fn) {
  const mine = !undoBucket;
  if (mine) undoBucket = { steps: [] };
  try { fn(); } finally {
    if (mine) {
      const b = undoBucket; undoBucket = null;
      if (b.steps.length) pushUndoEntry(b);
    }
  }
}

function pushUndoEntry(entry) {
  // "Removed. Undo" is the way back while the removal is the last change made.
  // After another change its button would undo that one instead: put it away.
  const line = document.getElementById('kiln-status');
  if (line?.dataset.tag === 'removed') line.hidden = true;
  editHistory.undo.push(entry);
  if (editHistory.undo.length > 100) editHistory.undo.shift();
  editHistory.redo.length = 0;
  updateUndoUi();
}

/** A publish, a draft, a schedule or a suggestion is a boundary: Undo does not reach back past it. */
function forgetEditHistory() {
  editHistory.undo.length = 0;
  editHistory.redo.length = 0;
  forgetBlocks();
  updateUndoUi();
}

/** Queue a binary to be committed with the next Publish (not immediately). Returns nothing. */
function stageBinary(repoPath, base64) {
  state.pendingBinaries.set(repoPath, base64);
  refreshPublishButton();
}

// A page React draws (initReactFields): start-up reaches these through the Publish button and the menu.
const reactLinks = linkBook(() => location.href);   // every link the app has shown since it was loaded
let reactOn = false;                  // the marked words of this page are kept up with as React draws
const reactDressed = new WeakMap();   // element → the reference it was last given
const reactSaved = new Map();         // ref → { was: [words], value }: published from this browser, not in the running script (reactKeep)
let reactWatcher = null;              // the MutationObserver
let reactFinger = null;               // where a finger was last set down, or null after a mouse
let reactPassing = null;              // the element "Press the button" is pressing: this one click is the app's
let reactLater = null, reactLaterN = 0;   // marked elements React has not taken over yet are looked for again
let reactUnsure = null;               // an earlier visit's publish, until one of its texts is seen (settleReact)
let places = null;                    // the pictures and links of the app (react-attrs.js)
let reactAnySeen = false;             // React's own marks were found; without them every marked element is taken as it is

// Two names that init() reaches, through runJournal() and checkForDraft(). They
// are declared here, above the line that starts the editor, so they hold their
// values whenever start-up gets to them: a name declared further down is
// undefined until the file has been read that far.
let journalBusy = false;   // a round of asking is under way: the next one waits for it (runJournal)
// Where this tab remembers which draft it resumed (retireResumedDraft, checkForDraft).
const draftResumedKey = () => `kiln_draft_resumed:${cfg.repo}:${state.page.path}`;
// What the service has said about AI: true, false, "not said" once its health
// answer has come without saying (an older service), or null while no answer
// has come (aiHere, noteAi). Start-up reaches it through hasFeature('ai').
let aiKnown = null;
// The look on a phone (phoneFor): made once per page, so the page's file is read once.
let phoneLooker = null;

init().catch(err => {
  console.error('[kiln]', err);
  if (err.kilnFriendly) {
    // A known, explainable failure (e.g. generated site): show it in-page.
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:2147483647;'
      + 'max-width:460px;background:#1c1c28;color:#e7e7ee;font:14px/1.55 -apple-system,sans-serif;'
      + 'padding:18px 20px;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.4)';
    box.innerHTML = `<strong style="color:#fff">Kiln couldn’t open this page</strong><br>`
      + err.kilnFriendly.replace(/</g, '&lt;')
      + `<br><button style="margin-top:12px;background:#6366f1;color:#fff;border:0;border-radius:8px;padding:7px 14px;cursor:pointer;font:inherit">Dismiss</button>`;
    box.querySelector('button').onclick = () => box.remove();
    document.body.appendChild(box);
  } else if (!document.getElementById('kiln-status')) {
    // Nothing of the editor is on the page yet, so there is no status line to
    // say it on, and the page used to stay as it was with no word at all.
    const f = readFailure(err);
    showNotice(f.kind === 'trouble'
      ? notStartedNotice({ way: signInWay(), f })
      : { text: 'Editing could not start on this page. Reloading it usually helps.', detail: '', button: 'Reload' },
    () => location.reload());
  } else {
    setStatus('Editing could not start on this page. Reloading it usually helps.', 'error');
  }
});

async function init() {
  if (cfg.sandbox) return initSandbox();
  if (!cfg.repo || !cfg.worker) {
    console.error('[kiln] window.KILN.repo and .worker are required');
    return;
  }
  // A page React draws is left alone until React has it: not one element of Kiln's is on it before (react-page.js).
  if (drawnByReact(cfg)) await reactReady({ doc: document, attr: SOURCE_ATTR });
  // An owner without GitHub is remembered in this browser (rememberKept), so
  // the card below leads the Google way even when the sign-in is already gone.
  state.kept = mode === 'admin' && wasKept();
  // The stored sign-in ran out by this browser's own clock, and the boot shim
  // dropped it as this page loaded (it loads this bundle to say so, and leaves
  // this marker). The page gets the card a sign-in the worker has ended gets,
  // and nothing else of the editor. Once: the next page has no sign-in to drop.
  if (window.__KILN_OVER) {
    showNotice(endedNotice({ way: signInWay(), draft: draftWaits() }), signInAgain);
    return;
  }
  injectStyles();
  // Asked once, alongside everything else and never waited for unless the
  // editor cannot start: where this address stands with the worker (plan-ended.js).
  const standing = askStanding({ worker: cfg.worker, origin: location.origin });

  if (mode === 'admin') {
    let stored = JSON.parse(localStorage.getItem(ADMIN_KEY));
    // Signed in the old way (a GitHub token in this browser): moved over to
    // an owner session when the worker keeps them, and carried on as before when not.
    if (stored?.token && !stored.session) stored = await adoptOwner(stored);
    if (stored?.session) {
      // The GitHub token stays on the worker: every GitHub call goes through its proxy with the session.
      state.gh = watched(makeGh({ mode: 'proxy', worker: cfg.worker, session: stored.session }));
    } else {
      state.gh = watched(withAutoRefresh(makeGh({ mode: 'direct', token: () => JSON.parse(localStorage.getItem(ADMIN_KEY)).token }), stored));
    }
    // An owner without GitHub is remembered in this browser: a sign-in that has ended gets no answer that says so.
    state.kept = !!stored?.session && wasKept();
    try {
      const user = stored?.session ? await ownerWho(stored.session) : await state.gh.request('GET', '/user');
      state.user = user.login || stored.login || '';
      if (stored?.session) rememberKept(user.kept === true);
      state.formsOn = !!stored?.session && user.forms === true;
    } catch (err) {
      // Only a real auth rejection should sign the owner out. A network or worker
      // blip (no HTTP status) must NOT nuke a valid session — that would log them
      // out every time their wifi hiccups. Surface it and let a reload recover.
      // With an owner session the worker answers: a 401 is an ended sign-in,
      // a 403 (this address refused, a plan that ended) or a 503 (GitHub out
      // of reach) keeps the session, as for an invited editor's page load.
      // The old way asks GitHub, whose refusal of the token ends the sign-in.
      const over = onLoadFailure(err, { mode, draft: draftWaits(), asking: stored?.session ? 'page' : 'who', kept: state.kept });
      if (over) {
        console.warn(over.drop ? '[kiln] the sign-in has ended' : '[kiln] could not verify session (offline?)', err);
        if (!over.drop && stored?.session && await saidPlanEnded(standing)) return;
        notStarted(over);
        return;
      }
      console.warn('[kiln] could not verify session (offline?)', err);
      setStatus(ownerWords('Can’t reach GitHub right now. Check your connection and reload.', state.kept), 'error');
      return;
    }
  } else {
    const sess = JSON.parse(localStorage.getItem(EDITOR_KEY));
    if (!sess) { localStorage.removeItem(EDITOR_KEY); location.reload(); return; }
    if (sess.repo !== cfg.repo) {
      // The sign-in was made under another repository name than the one the
      // site's config has now (the owner corrected it after a rename or a
      // move). It is of no use here: say so, instead of a silent reload.
      notStarted(onLoadFailure({ status: 401 }, { mode, draft: draftWaits() }));
      return;
    }
    state.gh = watched(makeGh({ mode: 'proxy', worker: cfg.worker, session: sess.session }));
    state.user = sess.name;
  }

  try {
    await loadPageSource();
  } catch (err) {
    // The worker no longer knows this sign-in (any 401, whatever it says).
    // The editor does not start: the stored sign-in is dropped, so /kiln
    // shows the sign-in again, and the page says what happened.
    // Trouble (no answer, a 5xx, a 429) and a 403 drop nothing: the page says
    // editing could not start and that the person is still signed in.
    const over = onLoadFailure(err, { mode, draft: draftWaits(), kept: state.kept });
    if (over) {
      console.warn(over.drop ? '[kiln] the sign-in has ended' : '[kiln] the page could not be read', err);
      // A site whose free trial or plan has ended is refused by the worker in a
      // way the browser hides, which reads as "could not be reached". When the
      // worker says that is what happened, the page says so, with the way out.
      if (!over.drop && await saidPlanEnded(standing)) return;
      notStarted(over);
      return;
    }
    // Source-mode pages are GENERATED — the URL usually has no committed HTML
    // file, and that must not kill the editor (§13). Boot with an empty page
    // index instead; HTML-mode editing simply has nothing to decorate, while
    // [data-kiln-source] fields still work. Everything else stays fatal.
    const sourcey = cfg.mode === 'source' || document.querySelector(`[${SOURCE_ATTR}]`);
    if (err.status !== 404 || !sourcey) throw err;
    state.page = { path: '', text: '', sha: null };
    state.fields = indexHtml('');
    state.baseline = {};
  }
  // An app's index.html is the empty frame its script draws into, never the page that is shown: no page file here.
  if (drawnByReact(cfg)) {
    state.page = { path: '', text: '', sha: null };
    state.fields = indexHtml('');
    state.baseline = {};
  }
  // Editors: learn our path/section scope BEFORE decorating, so out-of-scope
  // content never grows an edit handle (best-effort — offline means no scope data).
  // Whether the service has AI is asked here, while the editor starts, so the
  // answer has usually come before a toolbar or a dialog is drawn. Nothing
  // waits for it: until it comes the AI tools are not offered (ai-offered.js).
  if (!cfg.sandbox) workerHealth();
  if (mode === 'editor' && !cfg.sandbox) await presencePing();
  renderAdminBar();
  chromeDrawn = true;
  // §7.3: an html-mode page that resolved to committed BUILD OUTPUT gets a
  // blocking explanation instead of edit handles — editing it is silent data
  // loss (the next build erases the edit). Nothing else is withheld.
  if (await wrongModeGuard()) {
    setStatus('Editing is off: this page is build output (see the notice)', 'error');
  } else {
    decorateFields();
    await initSourceFields();
    revealFields();
    offerPendingRestore();
  }
  if (journalAll().length) runJournal();
  checkForDraft();
  startPresence();
  // A comment is filed under the page's file. A page the site builds from
  // content files has none, and the worker would refuse every comment on it.
  if (state.page?.path) initComments(cfg, mode, state, { ask, say, stopped }, modal, setStatus, hasFeature, KILN_CHROME);
  bootBlocks();
  // An invited editor's first session: the same three steps the demo shows,
  // once per browser. Only for someone who can publish this page themselves.
  if (mode === 'editor' && !isSuggestMode() && state.scope?.mode !== 'review' && pageInScope()) {
    initGuide({ cfg, audience: 'editor', mobileMq: MOBILE_MQ, guideUrl: helpLink(),
      unpublished: () => state.pending.size + state.pendingSource.size + state.pendingBinaries.size + state.pendingStructural.length,
      publishButton: () => document.getElementById('kiln-pubsheet-go') || document.getElementById('kiln-publish-quick') || document.getElementById('kiln-publish') });
  }
  // Owner-only: quietly check whether a newer editor build exists.
  if (mode === 'admin' && !cfg.sandbox) checkForUpdate();
  sayFormsBehind();   // a Kiln form on this page that is older than the service's list (nothing is asked where forms are off)
  startedUp = true;
  for (const open of onceStarted.splice(0)) open();
  openAsked({ suggestions: mode === 'admin' ? suggestionsPanel : null, comments: openComments }, { busy: () => !!document.getElementById('kiln-modal') });   // the link of the owner's email
  // A Save in Settings chose "Several pages together" with edits waiting and could not show them (it reloaded
  // the editor for a new layout, or the site settings were not saved): they are shown now, once.
  if (waitingLaterOpens(tabStorage(), way(), otherWaiting().length)) openWaitingSheet();

  window.addEventListener('beforeunload', (e) => {
    // Leaving to sign in again was chosen in a dialog that said what is kept.
    // Otherwise the browser asks "Leave site?" while there are unpublished edits,
    // as it always has, and while a save or a publish is still on its way to the
    // service (sending.js): "Save to all pages" takes ten seconds or more, and
    // leaving in that time lost the save without a word.
    // A part the person is typing in counts as well, although the short moment
    // after the last key may not have passed (typing-counts.js): the count and
    // the copy kept in the browser are brought up to date before the page goes.
    let edits = state.pending;
    try { saveTypingNow(); edits = withOpenBox(state.pending); } catch { /* the staged edits are still asked about */ }
    const unpublished = !!(edits.size || state.pendingBinaries.size || state.pendingStructural.length
      || withOpenSource(state.pendingSource).size);
    // "Several pages together": not asked when the copy kept in this browser is read back and holds
    // exactly what is on the page, and the page holds nothing a set cannot carry (leaveProven).
    let saved = false;
    try { saved = unpublished && leaveProven(edits); } catch { saved = false; }
    // One page at a time (and whenever the copy is not proven) asks exactly as it always did.
    const asks = saved ? asksBeforeLeaving({ toSignIn: leavingToSignIn, unpublished, sending: state.sending.any, saved })
      : asksBeforeLeaving({ toSignIn: leavingToSignIn, unpublished, sending: state.sending.any });
    if (asks) { e.preventDefault(); e.returnValue = ''; }
  });
}

/**
 * Runs a save or a publish as something being sent: from here until the
 * service has answered or the attempt has failed, leaving the page asks the
 * browser's "Leave site?" question first (sending.js). The demo sends nothing.
 */
function whileSending(work) {
  return cfg.sandbox ? work() : state.sending.during(work);
}

// ─── A sign-in that has ended ────────────────────────────────────────────────
// What a failed request means, and every sentence shown, is in
// sign-in-ended.js. Here: drop the stored sign-in and put the sentence on the
// page.

/** Unpublished edits to this page are saved in this browser (see "Crash-proof pending edits"). */
function draftWaits() {
  try {
    for (const p of [...pageFileCandidates(location.pathname, cfg.root || ''), location.pathname]) {
      if (readDraft(JSON.parse(localStorage.getItem(`kiln_pending:${cfg.repo}:${p}`)))?.count) return true;
    }
  } catch { /* unreadable: nothing is promised */ }
  return false;
}

/** The way back in, coming back to this page, where saved edits are put back without asking: GitHub for its owners, the site's sign-in card for everybody else. */
async function signInAgain() {
  leavingToSignIn = true;
  // Still here in a few seconds (the sign-in could not be reached, or the person came straight back): warn again on leaving.
  setTimeout(() => { leavingToSignIn = false; }, 5000);
  try { sessionStorage.setItem(BACK_KEY, '1'); } catch { /* private mode: the edits are offered back instead */ }
  try { localStorage.setItem('kiln_began', Date.now()); } catch { /* the site asks on the way back (src/kiln.js keep) */ }
  const way = signInWay();
  let entry = way === 'github' || cfg.entry === false ? '' : (typeof cfg.entry === 'string' && cfg.entry) || '/kiln';
  if (entry && !(await fetch(entry, { method: 'HEAD' }).then(r => r.ok, () => false))) entry = '';   // a site without the card: straight to Google, as before
  if (entry) localStorage.removeItem(mode === 'admin' ? ADMIN_KEY : EDITOR_KEY);   // the card sends a person who has a sign-in on to the site
  location.href = signInUrl({ worker: cfg.worker, origin: location.origin, path: location.pathname + location.search, repo: cfg.repo, way, entry });
}

/**
 * The page loaded and the editor cannot start: the sign-in is over (it is
 * dropped), or the page could not be read (it is kept). The editor has drawn
 * nothing yet and draws nothing: the page is what a signed-out visitor sees,
 * plus one sentence at the bottom of the screen (clear of a site's own
 * navigation) that can be put away.
 */
/** A site whose free trial or plan has ended: the page says so and nothing of the editor starts. True when it did. */
async function saidPlanEnded(standing) {
  const notice = planEndedNotice(await standing);
  if (!notice) return false;
  document.querySelectorAll('style[data-kiln]').forEach(st => st.remove());   // as notStarted does
  showNotice(notice, notice.link ? () => window.open(notice.link, '_blank', 'noopener') : null);
  return true;
}

function notStarted(over) {
  if (over.drop) localStorage.removeItem(mode === 'admin' ? ADMIN_KEY : EDITOR_KEY);
  document.querySelectorAll('style[data-kiln]').forEach(st => st.remove());   // every sheet the editor put in the page
  showNotice(over.notice, over.action === 'reload' ? () => location.reload() : signInAgain);
}

// ─── …found out while editing ────────────────────────────────────────────────
// Nothing staged is touched and nothing is reloaded. The unpublished edits are
// already saved in this browser ("Crash-proof pending edits"), and signing in
// again comes back to this page, where they are put back.

/** The saved copy in this browser holds every text edit staged right now (written, then read back). */
function draftSaved() {
  savePendingToStorage();
  try { return draftHolds(JSON.parse(localStorage.getItem(pendingStorageKey())), state.pending, state.pendingSource, state.typed); } catch { return false; }
}

/** The unpublished text, for "Copy my text": each edit as a person reads it on the page. */
function unpublishedText() {
  const items = [];
  for (const [key, v] of state.pending) {
    if (v.html !== undefined) items.push({ label: humanizeKey(key), text: renderedText(key, v.html) });
    if (v.attrs && 'alt' in v.attrs) items.push({ label: `${humanizeKey(key)} (picture description)`, text: v.attrs.alt });
    if (v.attrs && 'href' in v.attrs) items.push({ label: `${humanizeKey(key)} (link goes to)`, text: v.attrs.href });
  }
  for (const [ref, v] of state.pendingSource) items.push({ label: sourceName(ref), text: v.value });
  return editsAsText(items);
}

/**
 * What a request found out, as a dialog: where the edits stand, and what can
 * be done. `did` is the word for what was being done (see stopped()); true
 * and false are Publish and "nothing in particular". `typedNow` reads what
 * the person had typed into the panel they were in (see typedIn). Returns the
 * status line.
 *
 * The dialog goes over that panel and gives it back as it was when it is put
 * away, so nothing typed there is lost by being told.
 */
function stoppedDialog(f, did, typedNow = null) {
  if (did === true) did = 'published';
  did = did || '';
  const over = f.kind === 'ended';
  // Words still being typed into a field are part of what is kept: stage them, as Publish does.
  if (over) {
    if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
    if (sourceActive) commitSourceEdit();
  }
  // What was typed into the panel, read off the screen now. When the saved
  // copy can hold it, it is written there with the edits and read back before
  // anything is promised about it.
  const typed = (typeof typedNow === 'function' ? typedNow() : typedNow) || typedAnywhere();
  state.typed = over && typed?.keep ? { ...typed.keep, text: typed.text } : null;
  const counts = stagedCounts();
  const way = signInWay();
  const saved = over ? draftSaved() : false;
  const told = typed ? { name: typed.name, kept: !!state.typed && saved } : null;
  const d = !over
    ? publishRefused({ way, reason: f.reason, counts, did: did || 'changed', typed: told })
    : publishEnded({ way, ownerMust: f.ownerMust, message: f.message, counts, did, typed: told,
      survives: whatSurvives(counts, { saved, filesKept: [...state.pendingBinaries.keys()].filter(p => keptHere.has(p)).length }) });
  const again = () => stoppedDialog(f, did, typedNow);
  setStatus(d.status, 'error', { sticky: true, signIn: over, action: { label: d.signIn ? 'Sign in again' : 'What now', title: 'What happened, and what is kept', run: again } });
  // Staying on the page: what was typed is on screen again, in its panel, and
  // is not left in the saved copy to be offered back another day.
  const stays = () => { if (!leavingToSignIn && state.typed) { state.typed = null; savePendingToStorage(); } };
  const m = modal(`
    <h3>${escapeHtml(d.title)}</h3>
    <p style="margin:0;font-size:14.5px;line-height:1.55;color:#1c1c28">${escapeHtml(d.text)}</p>
    ${d.detail ? `<p style="margin:12px 0 0;border-left:2px solid #d5d8e0;padding-left:10px;font-size:13px;line-height:1.5;color:#4b5563">${escapeHtml(d.detail)}</p>` : ''}
    <textarea id="kiln-stop-text" readonly hidden rows="6" style="width:100%;box-sizing:border-box;font:13px/1.45 ui-monospace,Menlo,monospace;margin-top:4px"></textarea>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>${d.signIn ? 'Not now' : 'Close'}</button>
      ${d.copy ? `<button class="${d.signIn && !d.copyFirst ? 'kiln-btn-ghost' : 'kiln-btn-publish'}" id="kiln-stop-copy">Copy my text</button>` : ''}
      ${d.signIn ? `<button class="${d.copyFirst ? 'kiln-btn-ghost' : 'kiln-btn-publish'}" id="kiln-stop-go">Sign in again</button>` : ''}
    </div>`, { over: true, onClose: stays });
  const copy = m.querySelector('#kiln-stop-copy');
  if (copy) copy.onclick = async () => {
    // What was typed in the panel first, then the unpublished edits.
    const text = [typed ? editsAsText([{ label: typed.name.charAt(0).toUpperCase() + typed.name.slice(1), text: typed.text }]) : '', unpublishedText()].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      // No clipboard here: show the text, selected, to copy by hand.
      const box = m.querySelector('#kiln-stop-text');
      box.value = text; box.hidden = false; box.focus(); box.select();
    }
  };
  const go = m.querySelector('#kiln-stop-go');
  if (go) go.onclick = signInAgain;
  return d.status;
}

// ─── …on every other path that asks the worker ───────────────────────────────
// Publish was the first to say it. Everything else the editor asks with the
// person's sign-in (History, drafts, suggestions, comments, schedules, the
// picture list, AI assist, People, the site menu…) goes through one of two
// doors, and both are watched: the GitHub transport (the worker's proxy for an
// invited editor) and `ask` for the worker's own routes.

/**
 * A request, whoever made it, was answered that the sign-in has ended. The
 * first time, the status line says so and offers the way back in: that is all
 * a request the editor made on its own (who else is editing, comment counts,
 * whether a publish is live yet) ever shows. Something the person asked for
 * also opens the dialog, through stopped().
 */
function signInGone(err) {
  if (!chromeDrawn) return;   // while the editor is starting, init() says so on the page
  const f = readFailure(err);
  if (f.kind !== 'ended') return;
  const first = !signInOver;
  signInOver = f;
  // Asking who else is editing would only be refused again every half minute.
  clearInterval(presenceTimer);
  if (first) {
    setStatus('Your sign-in has ended.', 'error', { sticky: true, signIn: true,
      action: { label: f.ownerMust ? 'What now' : 'Sign in again', title: 'What happened, and what is kept', run: () => stoppedDialog(f, false) } });
  }
}

/** The GitHub transport, with every failed answer looked at for an ended sign-in. */
function watched(gh) {
  return {
    async request(method, path, body) {
      try { return await gh.request(method, path, body); } catch (err) { signInGone(err); throw err; }
    },
  };
}

/**
 * Whether the sign-in still stands, asked through the transport: the worker's
 * proxy answers an ended one with 401 whatever is asked (an invited editor),
 * and for the owner GitHub is asked, which renews a token that has run out.
 */
function signInStands() {
  return mode === 'admin'
    ? state.gh.request('GET', '/user')
    : state.gh.request('GET', `/repos/${cfg.repo}/git/ref/${encodeURIComponent('heads/' + (cfg.branch || 'main'))}`);
}

/** The worker's own routes, asked with the sign-in (worker-call.js): JSON back, or an error with the answer's status and body. */
const ask = makeAsk({
  // Only the old way's token is renewed by the check; an owner session is renewed by the worker.
  worker: cfg.worker, headers: workerAuthHeaders, stands: signInStands, renews: () => mode === 'admin' && !ownerSession(), ended: signInGone,
  fetchImpl: (url, init) => fetch(url, init),
});

function signInWay() { return wayOf({ mode, kept: state.kept }); }   // a declaration: init() uses it before this line is reached
const stagedCounts = () => ({ edits: state.pending.size, source: state.pendingSource.size, structural: state.pendingStructural.length, files: state.pendingBinaries.size });

/**
 * Something the person asked for was stopped by the answer it got. `did` is
 * the word for what they were doing ('saved', 'scheduled', 'posted'…; '' when
 * something was only being read). As at Publish: an ended sign-in (401) and,
 * when something was being changed, a change the sign-in does not allow (403)
 * open the dialog; trouble on the way (no answer, a 5xx, a 429) is one line
 * that says nothing was lost and to try again.
 *
 * Returns that line, for the place the person is looking at, or '' when the
 * answer is about something else and the caller keeps its own words.
 */
function stopped(err, did = '', typed = null) {
  const f = readFailure(err);
  if (f.kind === 'ended' || (f.kind === 'refused' && did)) return stoppedDialog(f, did, typed);
  if (f.kind === 'refused') return readRefused({ way: signInWay(), reason: f.reason });
  if (f.kind === 'trouble') return publishTrouble(f, stagedCounts(), did);
  return '';
}

/**
 * Everything typed into a panel's boxes, for stopped(): each box's label and
 * its words, as text to copy. The saved copy does not hold these, so the
 * dialog says they will need typing again and puts the copy first.
 * A box still holding what the panel put in it (a page's present title) was
 * not typed; `all` takes every box, for a panel that redraws its boxes with
 * what was typed (the site menu's rows).
 */
function typedIn(panel, all = false) {
  return () => {
    if (!panel.isConnected) return null;
    const items = [];
    for (const box of panel.querySelectorAll('input[type="text"], input[type="email"], input:not([type]), textarea')) {
      if (!box.value.trim() || box.readOnly || box.closest('[hidden]')) continue;
      if (!all && box.value === box.defaultValue) continue;
      const label = (box.closest('label')?.textContent || box.getAttribute('aria-label') || box.placeholder || '').replace(/\s+/g, ' ').trim();
      items.push({ label, text: box.value });
    }
    return items.length ? { name: 'what you typed here', text: editsAsText(items) } : null;
  };
}

/**
 * What is being typed somewhere on screen right now, for when the thing that
 * was stopped had no words of its own (Publish, a list being read, the editor
 * finding out by itself): a comment or a reply first, then the boxes of
 * whatever panel is open.
 */
function typedAnywhere() {
  const panel = document.getElementById('kiln-modal');
  return typedComment() || (panel && !panel.dataset.over ? typedIn(panel)() : null);
}

/** The same, for a failure that is told in the status line: what stopped() says, or the caller's own words. */
function say(err, did, own, typed = null) {
  const line = stopped(err, did, typed);
  const kind = readFailure(err).kind;
  if (kind === 'ended' || (kind === 'refused' && did)) return;   // the dialog has set its own line
  setStatus(line || own, 'error');
}

/** One sentence, at most one button, and a way to put it away. Styled inline: the editor's own styles are not on the page. */
function showNotice(notice, onButton) {
  document.getElementById('kiln-notice')?.remove();
  const box = document.createElement('div');
  box.id = 'kiln-notice';
  box.setAttribute('role', 'status');
  box.style.cssText = 'position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);'
    + 'z-index:2147483000;box-sizing:border-box;width:max-content;max-width:min(560px,calc(100vw - 24px));'
    + 'background:#1c1c28;color:#f1f1f6;font:400 14.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;'
    + 'padding:14px 44px 14px 16px;border:1px solid rgba(255,255,255,.14);border-radius:14px;'
    + 'box-shadow:0 12px 40px rgba(0,0,0,.38);text-align:left;letter-spacing:normal;text-transform:none';
  const text = document.createElement('p');
  text.textContent = notice.text;
  text.style.cssText = 'margin:0;color:inherit;font:inherit';
  box.appendChild(text);
  if (notice.detail) {
    const detail = document.createElement('p');
    detail.textContent = notice.detail;
    detail.style.cssText = 'margin:10px 0 0;padding-left:10px;border-left:2px solid rgba(255,255,255,.28);color:#c3c5d2;font:inherit;font-size:13px';
    box.appendChild(detail);
  }
  if (notice.button) {
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = notice.button;
    go.style.cssText = 'display:block;margin:12px 0 0;background:#fff;color:#1c1c28;border:0;border-radius:9px;'
      + 'padding:9px 16px;min-height:40px;font-family:inherit;font-size:14px;font-weight:600;line-height:1.2;cursor:pointer';
    go.onclick = onButton;
    box.appendChild(go);
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.setAttribute('aria-label', 'Dismiss');
  x.textContent = '✕';
  x.style.cssText = 'position:absolute;top:6px;right:6px;width:36px;height:36px;background:transparent;color:#c3c5d2;'
    + 'border:0;border-radius:8px;font-family:inherit;font-size:15px;font-weight:400;line-height:1;cursor:pointer';
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  x.onclick = close;
  document.addEventListener('keydown', onKey, true);
  box.appendChild(x);
  document.body.appendChild(box);
}

// ─── Update check (owner only) ───────────────────────────────────────────────
// Compare this bundle's build stamp (__KILN_VERSION__, injected by build.mjs)
// against the latest released one on GitHub (update-check.js: the `release`
// branch, not main). If a newer editor exists, show a
// dismissible notice pointing at `kiln update`. Throttled to once per 6h per
// browser, dismissal is remembered per-version, and it fails SILENTLY on any
// network/rate-limit error — a version check must never disrupt editing.
async function checkForUpdate() {
  const mine = (typeof __KILN_VERSION__ !== 'undefined') ? String(__KILN_VERSION__) : 'dev';
  if (mine === 'dev') return;
  const readLS = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  try {
    const cached = JSON.parse(readLS('kiln_update_check') || 'null');
    if (cached && Date.now() - cached.at < 6 * 3600 * 1000) {
      // Compared with the editor that runs now: it may have been brought up to date since the answer was kept.
      if (cached.latest && isStale(mine, cached.latest) && cached.latest !== readLS('kiln_update_dismissed')) showUpdateNotice(cached.latest);
      return;
    }
    // What was released (the `release` branch), not whatever is on main.
    const latest = await latestStamp();
    if (!latest) return;
    const stale = isStale(mine, latest);
    try { localStorage.setItem('kiln_update_check', JSON.stringify({ at: Date.now(), latest, stale })); } catch { /* private mode */ }
    if (stale && latest !== readLS('kiln_update_dismissed')) showUpdateNotice(latest);
  } catch { /* offline / rate-limited — never bother the user */ }
}

/**
 * The notice sits at the top of the screen, in the middle, which is where the
 * bar of "Make text/images editable" and of "click where it should go" sits
 * too. While such a bar is up (html.kiln-picking, pickBarChanged) the notice is
 * put away, and it comes back when the bar goes. Its ✕ is one of the editor's
 * own controls (KILN_CHROME), so no mode takes the click meant for it.
 */
function showUpdateNotice(latest) {
  if (document.getElementById('kiln-update-note')) return;
  const st = document.createElement('style');
  st.textContent = '#kiln-update-note{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147482100;'
    + 'display:flex;align-items:center;gap:12px;max-width:92vw;background:#1c1c28;color:#fff;border-radius:10px;'
    + 'padding:9px 10px 9px 15px;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.32)}'
    + '#kiln-update-note code{background:rgba(255,255,255,.14);padding:1px 6px;border-radius:5px;font-size:12px}'
    + '#kiln-update-note button{background:transparent;color:#fff;border:0;font-size:15px;cursor:pointer;padding:2px 4px;opacity:.7}'
    + '#kiln-update-note button:hover{opacity:1}'
    + '.kiln-picking #kiln-update-note{display:none}';
  document.head.appendChild(st);
  const el = document.createElement('div');
  el.id = 'kiln-update-note';
  el.innerHTML = `<span>A newer Kiln editor is available. Update: <code>${escapeHtml(UPDATE_COMMAND)}</code></span>`
    + '<button id="kiln-update-x" aria-label="Dismiss">✕</button>';
  document.body.appendChild(el);
  el.querySelector('#kiln-update-x').onclick = () => {
    try { localStorage.setItem('kiln_update_dismissed', latest); } catch { /* private mode */ }
    el.remove();
  };
}

/** The owner is signed in with an owner session: no GitHub token in this browser. */
function ownerSession() {
  if (mode !== 'admin') return '';
  try { return JSON.parse(localStorage.getItem(ADMIN_KEY) || 'null')?.session || ''; } catch { return ''; }
}

/** The worker's /healthz answer (null when it has none in JSON, or cannot be reached), asked once per page. */
function workerHealth() {
  if (!healthzAsk) {
    healthzAsk = fetch(`${cfg.worker}/healthz`)
      .then(res => (res.ok ? res.json().catch(() => null) : null))
      .catch(() => null)
      .then(health => { noteAi(health, true); return health; });
  }
  return healthzAsk;
}

/**
 * Who the owner session belongs to, asked of the worker (GET /auth/session).
 * Any 401, or an answer that is not a yes, is an ended sign-in.
 */
async function ownerWho(session) {
  const res = await fetch(`${cfg.worker}/auth/session`, { headers: { 'X-Kiln-Session': session } });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data && data.ok) return data;
  const err = new Error(`the sign-in could not be checked (${res.status})`);
  err.status = res.ok ? 401 : res.status;
  err.data = data && typeof data === 'object' ? data : {};
  throw err;
}

/**
 * Whether the owner has no GitHub account: Kiln keeps the site's files, and
 * the service says so in its /auth/session answer (`kept: true`). It is
 * remembered in this browser beside the sign-in, not in it: the page that
 * finds the sign-in ended gets no such answer, and the boot shim has by then
 * dropped a sign-in that ran out by the clock. That page still has to offer
 * the right way back in. Every answer from the service sets it afresh.
 */
function rememberKept(kept) {
  state.kept = kept;
  try {
    if (kept) localStorage.setItem(keptKey(), '1'); else localStorage.removeItem(keptKey());
  } catch { /* a browser that keeps nothing: known for this page load */ }
}

/** What rememberKept left in this browser for this site. */
function wasKept() {
  try { return localStorage.getItem(keptKey()) === '1'; } catch { return false; }
}

function keptKey() { return `kiln_kept:${cfg.repo}`; }   // declarations: init() uses them before this line is reached

/**
 * An owner signed in the old way holds a GitHub token in this browser. When
 * the worker keeps owner sessions, the token is handed to it once
 * (POST /auth/adopt), the stored sign-in becomes the session it answers
 * with, and the token is forgotten. Anything else (an older worker, a
 * refusal, no answer) leaves the sign-in as it was, and the next page tries again.
 */
async function adoptOwner(stored) {
  try {
    if ((await workerHealth())?.ownerSessions !== true) return stored;
    const res = await fetch(`${cfg.worker}/auth/adopt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: stored.token, ...(stored.sid && { sid: stored.sid }), repo: cfg.repo }),
    });
    const data = await res.json().catch(() => ({}));
    // Every refusal leaves the old sign-in as it is. A 401 too: the token may
    // only have run out, which the old way's renewal mends (and the next page
    // moves it over); when it cannot be renewed, the sign-in-ended notice follows from that.
    if (!res.ok || !data?.ok || !/^[a-f0-9]{64}$/.test(String(data.session || ''))) return stored;
    const next = { session: data.session, login: String(data.login || ''), repo: cfg.repo, exp: Number.isFinite(data.exp) ? data.exp : null };
    localStorage.setItem(ADMIN_KEY, JSON.stringify(next));
    return next;
  } catch {
    return stored;
  }
}

/** The old way only: admin tokens expire after 8h; refresh through the worker-held refresh token. */
function withAutoRefresh(gh, stored) {
  return {
    async request(method, path, body) {
      try {
        return await gh.request(method, path, body);
      } catch (err) {
        if (err.status !== 401 || !stored?.sid) throw err;
        const res = await fetch(`${cfg.worker}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sid: stored.sid }),
        });
        const data = await res.json().catch(() => ({}));
        if (!data.token) {
          // Sign out ONLY when the worker says the refresh token is dead (401).
          // A transient 5xx/network failure must not destroy a session that will
          // work again once the worker recovers — just fail this one request.
          if (res.status >= 500 || res.status === 429) err.signIn = 'trouble';   // the renewal could not be had: not a sign-out
          // While the editor is starting, init() says so on the page. Once it
          // is running, nothing is reloaded under the person's edits: the
          // status line says so (signInGone), and the dialog what is kept.
          if (res.status === 401) err.signIn = 'ended';
          throw err;
        }
        localStorage.setItem(ADMIN_KEY, JSON.stringify({ ...stored, token: data.token, exp: data.exp }));
        return gh.request(method, path, body);
      }
    },
  };
}

// ─── Page source ─────────────────────────────────────────────────────────────

async function loadPageSource() {
  const candidates = pageFileCandidates(location.pathname, cfg.root || '');
  try {
    state.page = await resolvePageFile(state.gh, cfg.repo, candidates, cfg.branch || 'main');
    // The page has a new address, and the site still shows it at the old one for a minute: its file is where the small page there leads (move-page.js).
    const away = leadsAway(state.page.text);
    if (away) { const path = decodeURIComponent(new URL(away, `https://site.invalid/${state.page.path.split('/').map(encodeURIComponent).join('/')}`).pathname.slice(1)).replace(/\/$/, '/index.html'); state.page = { path, ...await getFile(state.gh, cfg.repo, path, cfg.branch || 'main') }; }
  } catch (err) {
    if (err.status === 404) {
      // The URL doesn't map to an HTML file in the repo — almost always a site
      // built by a generator (Hugo/Jekyll/11ty/Next export) where the served
      // page has no matching source file. Explain it instead of a dead console error.
      err.kilnFriendly = ownerWords("Kiln edits the HTML file for this page in your repository, but couldn't find one", state.kept)
        + ` (looked for: ${candidates.join(', ')}). This usually means the site is produced by a`
        + ` build tool, so the page you see is not kept as a file the way you see it. Kiln works on sites whose pages`
        + ` are kept as HTML files. See the docs.`;
    }
    throw err;
  }
  await fileAfterWholePage();
  state.fields = indexHtml(state.page.text);
  // Snapshot every field's source value: publish uses this to detect when
  // ANOTHER editor changed the same field while we were editing (see publish()).
  state.baseline = readValues(state.page.text);
  for (const w of state.fields.warnings) console.warn('[kiln]', w);
  noteFileLists();
  noteFileFields();
}

/** The page's file read again after a save of something else on it. What waits for Publish still rests on what it was made from. */
async function rereadPage() {
  const old = state.page, prior = priorHere();
  const edits = [...state.pending].flatMap(([key, v]) => [...(v.html !== undefined ? [{ key }] : []), ...Object.keys(v.attrs || {}).map(attr => ({ key, attr }))]);
  const values = withAttrs(state.baseline || {}, old?.text, edits);
  await loadPageSource();
  if (!edits.length || !old?.path || old.path !== state.page.path) return;
  // What an edit was made against is kept as after a reload (before.js), so what is in the file now is asked about before anything is written over it.
  const held = (e) => { const c = carried(prior, e.key); return e.attr === undefined ? c?.was !== undefined : !!c?.attrs && Object.hasOwn(c.attrs, e.attr); };
  state.before = reviewed(prior, { path: old.path, sha: prior ? prior.sha : old.sha, keys: edits.filter(e => !held(e)).map(comparedAs), values });
}

/**
 * The page was reloaded by "Make this whole page editable" (whole-page.js
 * says why this is needed): if the file just read is still the one from
 * before that write, it is read again, past every store of earlier answers,
 * until it holds the marks that were saved. A few seconds at the most; after
 * that the editor starts with what it has, as it would have without this.
 */
async function fileAfterWholePage() {
  let note = null;
  try { note = sessionStorage.getItem(WHOLE_PAGE_NOTE); sessionStorage.removeItem(WHOLE_PAGE_NOTE); } catch { /* private mode: nothing was left */ }
  if (!note || !state.page?.path) return;
  for (let i = 0; i < 5 && fileIsBehind(note, state.page.path, state.page.text); i++) {
    await new Promise(r => setTimeout(r, 700));
    try { state.page = { path: state.page.path, ...(await getFile(state.gh, cfg.repo, state.page.path, cfg.branch || 'main', true)) }; }
    catch (err) { console.warn('[kiln] whole page: the file was not read again', err); return; }
  }
}

/** Auth headers for worker endpoints, whichever way this session signed in. */
function workerAuthHeaders() {
  if (mode === 'admin') {
    const a = JSON.parse(localStorage.getItem(ADMIN_KEY) || 'null');
    if (a?.session) return { 'X-Kiln-Session': a.session };   // the worker uses the token it keeps
    return a?.token ? { Authorization: `Bearer ${a.token}` } : {};   // the old way
  }
  const e = JSON.parse(localStorage.getItem(EDITOR_KEY) || 'null');
  return e ? { 'X-Kiln-Session': e.session } : {};
}

// ─── Presence: who else is editing this page ─────────────────────────────────
// Advisory awareness, not locking — Kiln merges different-field edits cleanly
// at publish time, and same-field overwrites are gated by a confirm in publish().

/** This bundle's build stamp (scripts/build.mjs). */
const EDITOR_BUILD = (typeof __KILN_VERSION__ !== 'undefined') ? String(__KILN_VERSION__) : 'dev';

let presenceTimer = null;
let presenceTickN = 0;
let presenceRefused = false;   // signed in, and the worker will not list this person: not asked again
let leaving = false;           // signing out: the service is told this person has left, and no ping follows it
async function presencePing() {
  if (signInOver || leaving) return;   // nobody is signed in to be shown
  if (!presenceRefused) try {
    // An ended sign-in is answered 403 here; `ask` finds out which it is, and the status line says so.
    // `build`: this editor's build, so the operator can see which editor each site runs (KLR-18).
    const data = await ask('/presence', { method: 'POST', body: { repo: cfg.repo, path: location.pathname, name: state.user, build: EDITOR_BUILD } });
    if (data.scope) state.scope = data.scope;   // editor path/section grants (see decorateFields)
    // A suggest-mode grant can arrive on a later tick (first ping offline) or
    // change mid-session — keep the Publish button and gating honest. Both are
    // idempotent and null-guarded before the bar renders.
    refreshPublishButton();
    applyFeatureGating();
    // One row per person, however many tabs they have open, and never this person (online.js).
    if (leaving) return;   // answered after this person signed out
    state.online = peopleOnline(data.online, state.user);
    updatePresenceUI(data.others || []);
    updateOnlineChip();
    // Open-suggestions badge (admins): piggyback on the presence heartbeat, but
    // lazily — every 3rd tick (~90s), a review-queue count doesn't need realtime.
    // A person who may only suggest asks the same way what became of their own.
    presenceTickN++;
    if ((mode === 'admin' || isSuggestMode()) && presenceTickN % 3 === 1) refreshSuggestBadge();
  } catch (err) {
    // offline blip — presence is best-effort
    if (readFailure(err).kind === 'refused') presenceRefused = true;
  }
  if (signInOver) return;
  commentsTick();   // comment badge/pins ride the same 30s tick (no second timer)
}

/** A small "who's online" pill in the Kiln menu header — everyone editing the site now. */
function updateOnlineChip() {
  const host = document.querySelector('#kiln-fab-menu .kiln-fab-head') || document.getElementById('kiln-topbar');
  if (!host) return;
  let chip = document.getElementById('kiln-online');
  const others = state.online || [];
  if (!others.length) { chip?.remove(); return; }
  if (!chip) {
    chip = document.createElement('button');
    chip.id = 'kiln-online';
    chip.type = 'button';
    host.appendChild(chip);
    chip.onclick = (e) => { e.stopPropagation(); whoIsOnlinePanel(); };
  }
  chip.innerHTML = `<span class="kiln-online-dot"></span>${onlineLabel(others)}`;
  chip.title = 'See who else is editing the site';
}

function whoIsOnlinePanel() {
  const rows = (state.online || []).map(o => {
    const where = o.page && o.page !== location.pathname ? `<small>editing ${escapeHtml(o.page)}</small>` : '<small>on this page</small>';
    return `<div class="kiln-inv-row"><span><strong>${escapeHtml(o.name)}</strong> ${where}</span>
      <small class="kiln-dim">${escapeHtml(o.role || 'editor')}</small></div>`;
  }).join('');
  modal(`<h3>Editing right now</h3>
    <p class="kiln-dim">People signed into Kiln on this site in the last minute or so.</p>
    <div class="kiln-inv-list">${rows || '<p class="kiln-dim">Just you.</p>'}</div>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
}

// ─── Editing scope (invited editors) ─────────────────────────────────────────
// Admins set per-person paths (enforced by the worker on every write) and
// optional section prefixes (data-cms key prefixes; guides the UI so editors
// only see handles on what they're meant to touch).

function pageInScope(path = state.page.path) {
  const ps = state.scope?.paths;
  if (!ps || !ps.length || ps.some(p => p === '' || p === '*' || p === '**')) return true;
  const f = String(path).replace(/^\/+/, '');
  return ps.some(p => {
    const pre = String(p).replace(/^\/+/, '').replace(/\/+$/, '');
    return !pre || f === pre || f.startsWith(pre + '/');
  });
}

/** What keeps this person from the site's content files, as lockReason takes it: they only suggest, or they are limited to parts of pages. */
function sourceSeat() {
  if (isSuggestMode()) return 'suggest';
  const ks = mode === 'editor' && !cfg.sandbox ? state.scope?.keys : null;
  return ks?.length && !ks.includes('') ? 'parts' : null;
}

function keyInScope(key) {
  const ks = state.scope?.keys;
  if (!ks || !ks.length) return true;
  return ks.some(p => key === p || key.startsWith(p));
}

/**
 * What an invited editor with limits is told about this page, after their
 * name (your-pages.js): that it is not one of theirs and which are, or that
 * only its outlined parts are. '' for the owner, the demo, someone who only
 * comments (they have a line of their own) and a page the site builds from
 * content files (what is theirs there is decided field by field).
 * `tell` is what is asked of those facts: the sentence, or whether there is
 * nothing on this page for them to change (nothingToChangeHere).
 */
function limitsHere(tell = limitsSaid) {
  if (mode !== 'editor' || cfg.sandbox || !state.page?.path || state.scope?.mode === 'review') return '';
  const partsLimited = !!state.scope?.keys?.length;
  // A part inside a list goes by the list's name, as it does when it is outlined.
  const nameOf = (el) => (el.closest('[data-cms-repeat]') || el).getAttribute('data-cms-repeat') || el.getAttribute('data-cms');
  return tell({
    pageMine: pageInScope(), paths: state.scope?.paths, root: cfg.root, suggest: state.scope?.mode === 'suggest', partsLimited,
    anyPart: !partsLimited || [...document.querySelectorAll('[data-cms],[data-cms-repeat]')].some(el => keyInScope(nameOf(el) || '')),
  });
}

/**
 * An invited editor on a page they cannot change at all (your-pages.js
 * nothingToChange). Publish, Discard edits and Schedule for later could do
 * nothing there, so the menu leaves them out (refreshPublishButton), and the
 * status line says which pages are theirs. Asked of the same facts as the
 * sentence, so the two cannot disagree.
 */
function nothingToChangeHere() {
  return limitsHere(nothingToChange) === true;
}

/** Suggest-mode editor: their Publish proposes instead of committing (worker-enforced). */
function isSuggestMode() {
  return mode === 'editor' && !cfg.sandbox && state.scope?.mode === 'suggest';
}

/** Whether the current editor may use a given menu feature. Admins get everything. */
function hasFeature(feature) {
  const granted = hasGrant({ mode, sandbox: !!cfg.sandbox, features: state.scope?.features }, feature);
  // The AI tools are shown only where the service has AI (ai-offered.js).
  return feature === 'ai' ? aiOffered({ granted, sandbox: !!cfg.sandbox, known: granted && !cfg.sandbox ? aiHere() : null }) : granted;
}

/**
 * What the service has said about AI, for someone who would be shown the AI
 * tools. Nothing is waited for: until an answer has come this is null, and the
 * tools are not offered (they used to be, and on a site with no AI they were
 * there for the first seconds after sign-in and then went). A tab that was
 * told "no AI" earlier in this visit remembers it. The health answer is asked
 * once per page (it is not a request the service counts): init() asks it
 * while the editor starts, so it has usually come before anything is drawn.
 */
function aiHere() {
  if (aiKnown === null) { aiRecall(); workerHealth(); }
  return aiKnown;
}

/** A tab that was told "no AI" earlier in this visit remembers it. */
function aiRecall() {
  if (aiKnown !== null) return;
  try { if (sessionStorage.getItem(noAiKey(cfg.worker)) === '1') aiKnown = false; } catch { /* nothing remembered */ }
}

/**
 * An answer of the service that may say whether it has AI (/healthz, the
 * people answer, a 501 from an AI request). `health`: it is the health
 * answer. When that one has come and does not say, the service is an older
 * one, and its tools are offered as they always were (ai-offered.js aiAfter).
 */
function noteAi(answer, health = false) {
  if (cfg.sandbox) return;
  aiRecall();
  const has = aiAfter(aiKnown, answer, { health });
  if (has === aiKnown) return;
  aiKnown = has;
  if (typeof has !== 'boolean') return;   // an older service that does not say: nothing to remember
  try {
    if (has) sessionStorage.removeItem(noAiKey(cfg.worker));
    else sessionStorage.setItem(noAiKey(cfg.worker), '1');
  } catch { /* remembered for this page only */ }
  // No AI here: the buttons already on the page go, and none is drawn again.
  if (!has) { try { document.querySelectorAll('#kiln-ai, #kiln-ai-menu').forEach(el => el.remove()); } catch { /* no page yet */ } }
}

/** The guide for whoever is signed in, and the menu's "Help" that opens it in a new tab. */
function helpLink() {
  return helpUrl({ mode, sandbox: !!cfg.sandbox, role: state.scope?.role || null });
}
function openHelp() {
  window.open(helpLink(), '_blank', 'noopener');
}

/** The two structure tools: granted, on a page this person can write, by someone who publishes. */
function canMakeEditable() {
  if (drawnByReact(cfg)) return false;   // marks are put into an app's code once, never from the page
  return offersMakeEditable({ mode, sandbox: !!cfg.sandbox, features: state.scope?.features,
    scopeMode: state.scope?.mode || null, pageInScope: mode === 'editor' && !cfg.sandbox ? pageInScope() : true });
}

/** Hide menu items an invited editor hasn't been granted (applied after the bar renders). */
function applyFeatureGating() {
  // Comments are filed under the page's file, and a page the site builds from
  // content files has none: not offered there, to anyone (startLine says so
  // to the person who came only to comment).
  if (!cfg.sandbox && state.page && !state.page.path) { const c = document.getElementById('kiln-comments'); if (c) c.style.display = 'none'; }
  // What is already scheduled is counted once at the start, so the menu can
  // offer the list with no edit on the page. For the owner too: this sits
  // above the line that sends the owner on, which is where it was missed
  // (after a reload the owner's menu had no "Scheduled changes").
  if (!cfg.sandbox && !state.scheduledAsked && (mode === 'admin' || (hasFeature('schedule') && !isSuggestMode()))) {
    state.scheduledAsked = true;
    fetchScheduled().catch(() => {});
  }
  if (mode === 'admin' || cfg.sandbox) { hideEmptyGroups(); return; }
  // 'suggestreview' is deliberately not in the worker's GRANTABLE_FEATURES, so
  // no invited editor ever has it — the review queue stays admin-only.
  const map = { 'kiln-menu': 'menu', 'kiln-theme': 'theme', 'kiln-findreplace': 'findreplace', 'kiln-newpost': 'newpost',
    'kiln-pagesettings': 'pagesettings', 'kiln-history': 'history', 'kiln-makeblock': 'makeeditable', 'kiln-addsection': 'makeeditable',
    'kiln-suggestions': 'suggestreview', 'kiln-comments': 'comments', 'kiln-ai': 'ai', 'kiln-blocks-layer': 'blocks' };
  for (const [id, feat] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el && !hasFeature(feat)) el.style.display = 'none';
  }
  // Granted, and still nothing the service would take from them (grants.js): a page or a menu outside what is theirs.
  for (const [id, feat, offers] of [['kiln-newpost', 'newpost', offersNewPage], ['kiln-menu', 'menu', offersMenu]]) {
    const el = document.getElementById(id);
    if (el && !offers({ mode, sandbox: cfg.sandbox, granted: hasFeature(feat), scope: state.scope })) el.style.display = 'none';
  }
  // Draft/Schedule/Share-preview live in the pending-edits group; gate them too.
  // Suggest-mode editors lose Schedule (a schedule fires as a direct commit —
  // the worker rejects it anyway) and Share preview (their preview branch is
  // written per-suggestion instead); drafts stay — kiln-drafts never goes live.
  if (!hasFeature('draft')) { const d = document.getElementById('kiln-draft'); if (d) d.dataset.gated = '1'; }
  // Suggest-mode editors also lose Theme: its Apply writes stylesheets to the
  // live branch directly, which the worker refuses for suggest sessions anyway.
  if (isSuggestMode()) { const t = document.getElementById('kiln-theme'); if (t) t.style.display = 'none'; }
  if (!hasFeature('schedule') || isSuggestMode()) { const s = document.getElementById('kiln-schedule'); if (s) s.dataset.gated = '1'; }
  if (!hasFeature('draft') || isSuggestMode()) { const p = document.getElementById('kiln-sharepreview'); if (p) p.dataset.gated = '1'; }
  hideEmptyGroups();
}

/** A group of the menu with none of its items on offer does not keep its heading. */
function hideEmptyGroups() {
  for (const g of document.querySelectorAll('#kiln-fab-menu .kiln-fab-group:not(#kiln-grp-edits)')) {
    g.hidden = ![...g.querySelectorAll('button')].some(b => b.style.display !== 'none' && !b.hidden);
  }
}

function renderScopeNote() {
  if (document.getElementById('kiln-scope-note')) return;
  const note = document.createElement('div');
  note.id = 'kiln-scope-note';
  // The same sentence the status line says (your-pages.js), kept on the page.
  note.innerHTML = `<span class="kiln-presence-dot"></span>${escapeHtml(limitsHere() || limitsSaid({ pageMine: false, paths: state.scope?.paths, root: cfg.root }))}`;
  document.body.appendChild(note);
}

function startPresence() {
  if (cfg.sandbox || presenceTimer) return;
  presencePing();
  // Every 30 seconds while the tab is in view; a tab left in the background asks nothing (each ask costs the
  // service KV reads and, on a copy someone runs themselves, listings from a small daily allowance), drops off
  // others' list after about six minutes, and asks at once when it is looked at again.
  presenceTimer = setInterval(() => { if (document.visibilityState !== 'hidden') presencePing(); }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') presencePing();
  });
}

function updatePresenceUI(others) {
  state.othersEditing = others;
  let chip = document.getElementById('kiln-presence');
  if (!others.length) { chip?.remove(); return; }
  const label = others.length === 1
    ? `${others[0].name} is also editing this page`
    : `${others.map(o => o.name).join(', ')} are also editing this page`;
  if (!chip) {
    chip = document.createElement('div');
    chip.id = 'kiln-presence';
    document.body.appendChild(chip);
  }
  chip.innerHTML = `<span class="kiln-presence-dot"></span>${escapeHtml(label)}. Your edits merge unless you change the same text`;
}

// ─── Field decoration + inline editing ───────────────────────────────────────

function decorateFields() {
  // Out-of-scope page for this editor: leave everything read-only, say why.
  // (A page built from content files has no file of its own: what this person
  // may edit on it is decided field by field, in initSourceFields.)
  if (mode === 'editor' && state.page.path && !pageInScope()) { renderScopeNote(); return; }
  // Review-mode seats comment; they never see edit affordances.
  if (mode === 'editor' && state.scope?.mode === 'review') return;

  // A photo in a Kiln gallery with no marker of its own (added before the
  // editor marked them, or by hand) could not be replaced or described: it is
  // marked as the picture it is, and published with its list like any other part.
  document.querySelectorAll('[data-kiln-gallery] figure > img:not([data-cms])').forEach(markGalleryPhoto);

  document.querySelectorAll('[data-cms]').forEach((el) => {
    // §4.3 precedence: an element carrying BOTH data-cms and data-kiln-source
    // is a source field — never guess silently (initSourceFields warns once).
    if (el.hasAttribute(SOURCE_ATTR)) return;
    const key = el.getAttribute('data-cms');
    const source = state.fields.fields.get(key);
    const inRepeat = !!el.closest('[data-cms-repeat]');
    if (!source && !inRepeat) {
      console.warn(`[kiln] "${key}" is on the page but not in ${state.page.path}`);
      return;
    }
    if (source && (source.kind === 'list' || source.kind === 'menu')) return; // structural, never inline-editable
    // Fields inside a repeat publish through their container, so the CONTAINER's
    // scope governs them. Never set a per-field title inside a repeat — it would
    // be committed into the container HTML on the next reorder/edit.
    if (inRepeat) {
      if (keyInScope(el.closest('[data-cms-repeat]').getAttribute('data-cms-repeat'))) decorateField(el, key);
      return;
    }
    if (!keyInScope(key)) { el.title = 'Not in your editing scope'; return; }
    decorateField(el, key);
  });

  document.querySelectorAll('[data-cms-repeat]').forEach((container) => {
    const key = container.getAttribute('data-cms-repeat');
    if (!state.fields.fields.has(key)) {
      console.warn(`[kiln] repeat "${key}" not found in ${state.page.path}`);
      return;
    }
    if (!keyInScope(key)) { container.title = 'Not in your editing scope'; return; }
    setupRepeat(container, key);
  });

  watchBar();

  // Clicking away SAVES your edit (staged for Publish). Esc reverts it.
  // The image popover and its drag handle are body-level editor chrome, NOT
  // outside clicks — committing on them rewrote the field's innerHTML mid-
  // resize, detaching the very image the handle was resizing (drags after the
  // first then moved an orphaned element, and the in-flight resample corrupted
  // the staged-upload map).
  document.addEventListener('click', (e) => {
    if (state.active && !state.active.contains(e.target)
      && !e.target.closest('#kiln-toolbar, #kiln-imgpop, #kiln-ai-menu, .kiln-img-handle, .kiln-keeps-edit')) {
      commitEdit(state.active, state.active.getAttribute('data-cms'));
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.active) cancelEditing();
  });

  // Clicking an image INSIDE a field being edited opens size/remove controls
  // for that one image (the style survives commit — the sanitizer allows it).
  document.addEventListener('click', (e) => {
    if (state.active && e.target.tagName === 'IMG' && state.active.contains(e.target)) {
      e.preventDefault();
      inlineImgPopover(e.target);
    }
  });
}

// ─── A block's buttons under the site's own bar (under-bar.js) ───────────────
// A header the site keeps at the top of the screen covers what scrolls under
// it. A block's buttons are stacked above the whole page, so they are hidden
// for as long as any part of them is under such a bar.

let barFrame = 0;
let barWatched = false;
function barSoon() {
  if (barFrame) return;
  barFrame = requestAnimationFrame(() => { barFrame = 0; hideUnderBar(); });
}

function hideUnderBar() {
  const ctls = document.querySelectorAll('.kiln-item-ctl');
  if (!ctls.length) return;
  // The box of the fixed or sticky element that `el` is, or is inside.
  const pinned = (el) => {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (pos === 'fixed' || pos === 'sticky') { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; }
    }
    return null;
  };
  // What is painted along the top edge of the screen, at a few places across it.
  let cover = 0;
  for (const y of [2, 18]) {
    for (const part of [0.25, 0.5, 0.75]) {
      const x = Math.round(window.innerWidth * part);
      const first = document.elementsFromPoint(x, y).find(el => !isKilnChrome(el));   // Kiln's own are above it: look through them
      if (first) cover = Math.max(cover, coverBottom([{ kiln: false, pinned: pinned(first) }], window.innerHeight));
    }
  }
  for (const ctl of ctls) ctl.classList.toggle('kiln-under-bar', isUnder(ctl.getBoundingClientRect(), cover));
}

/** Look whenever the page moves: at most once a frame, and only on a page that has lists. */
function watchBar() {
  if (barWatched || !document.querySelector('.kiln-item-ctl')) return;
  barWatched = true;
  window.addEventListener('scroll', barSoon, { passive: true, capture: true });
  window.addEventListener('resize', barSoon);
  barSoon();
}

/**
 * Nothing on a page looks editable until the pointer happens to be over it, and
 * a phone has no pointer. So when editing starts, every field shows its outline
 * for a moment and fades back (CSS: .kiln-reveal). Touch devices also keep a
 * faint outline at rest. Under prefers-reduced-motion there is no fade: the
 * outlines show, then go.
 */
function revealFields() {
  const root = document.documentElement;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.add('kiln-reveal');
  setTimeout(() => root.classList.remove('kiln-reveal'), still ? 1500 : 2100);
}

/**
 * "Describe" on the small bar of a picture inside a paragraph: the question a
 * replaced picture is asked (describe-picture.js), with this picture's own
 * words in the box. The answer goes on the picture, and the paragraph's own
 * commit keeps it, like the picture's size. The dialog does not end the
 * editing of the paragraph (kiln-keeps-edit).
 */
async function describeInline(img) {
  const was = img.getAttribute('alt') || '';
  const ask = (html, opts) => { const m = modal(html, opts); m.classList.add('kiln-keeps-edit'); return m; };
  const typed = await askDescription(ask, was, describeOwnCopy(was));
  if (typed === null || !img.isConnected) return;
  if (typed !== was) {
    img.setAttribute('alt', typed);
    // A paragraph that is no longer being edited is committed now, so the description is staged with it.
    const field = img.closest('[data-cms]');
    if (field && !state.active) commitEdit(field, field.getAttribute('data-cms'));
  }
  setStatus(describedWords(typed), 'saved');
}

/** Mini popover for an image inside a rich-text field: width presets, its description, and remove. */
function inlineImgPopover(img) {
  document.getElementById('kiln-imgpop')?.remove();
  const pop = document.createElement('div');
  pop.id = 'kiln-imgpop';
  pop.innerHTML = `<span class="kiln-tb-label">image</span>
    ${['25%', '50%', '75%', '100%'].map(s => `<button class="kiln-tb-fmt" data-w="${s}">${s}</button>`).join('')}
    <button class="kiln-tb-fmt" data-w="orig" title="Original size">Auto</button>
    ${canCrop(largestAddress(img)) ? '<button class="kiln-tb-fmt" data-crop="1" title="Choose which part of the picture stays">Crop</button>' : ''}
    <button class="kiln-tb-fmt" data-describe="1" title="${escapeHtml(describeHint(img.getAttribute('alt')))}">${DESCRIBE_BUTTON}</button>
    <button class="kiln-tb-fmt" data-x="1" title="Remove this image">✕</button>`;
  document.body.appendChild(pop);
  const r = img.getBoundingClientRect();
  const above = r.top - pop.offsetHeight - 8;
  pop.style.top = `${(above >= 8 ? above : r.bottom + 8) + window.scrollY}px`;
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + window.scrollX}px`;
  pop.querySelectorAll('button').forEach(b => {
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the field's selection
    b.onclick = (e) => {
      e.stopPropagation(); e.preventDefault();
      if (b.dataset.describe) { describeInline(img); return; }
      if (b.dataset.crop) { cropPicture(img, (file) => putInline(img, file)); return; }
      if (b.dataset.x) { img.remove(); handle.remove(); pop.remove(); return; }
      if (b.dataset.w === 'orig') { img.style.removeProperty('width'); img.style.removeProperty('height'); }
      else { img.style.width = b.dataset.w; img.style.height = 'auto'; }
      window.dispatchEvent(new Event('resize')); // nudge the handle back into place
    };
  });
  // Inline images get the same corner drag handle as swappable ones (stage=false:
  // the surrounding field's commit persists the change).
  const handle = enableImageDragResize(img, null, false);
  const away = (e) => {
    if (!pop.contains(e.target) && e.target !== img && !e.target.closest('.kiln-img-handle')) {
      pop.remove(); handle.remove(); document.removeEventListener('click', away, true);
    }
  };
  setTimeout(() => document.addEventListener('click', away, true), 0);
}

/** Another file for a picture inside a text: shown now, kept with the text it stands in. */
async function putInline(img, file) {
  const made = await downscale(file, 2400);
  if (cfg.sandbox) {
    if (refusedByDemo(made)) return false;
    img.src = `data:${made.type};base64,${made.base64}`;
  } else {
    const at = picturesAt(img), name = `${file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-[a-z0-9]{8}$/, '') || 'image'}-${Date.now().toString(36)}.${made.ext}`;
    stageBinary((cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${at}/${name}`, made.base64);
    masterBitmaps.set(`/${at}/${name}`, await createImageBitmap(made.blob));
    img.src = URL.createObjectURL(made.blob);
    img.setAttribute('data-kiln-src', `/${at}/${name}`);
    img.removeAttribute('data-kiln-master');
  }
  img.removeAttribute('srcset');
  // A text that is no longer being edited is committed now, so that the picture waits for Publish with it.
  const field = img.closest('[data-cms]');
  if (field && !state.active) commitEdit(field, field.getAttribute('data-cms'));
  return true;
}

/** A gallery's photo is an editable picture: it can be replaced and described like any other. */
function markGalleryPhoto(img) {
  img.setAttribute('data-cms', 'gallery_photo');
  img.setAttribute('data-cms-attr', 'src');
}

/**
 * A part that is one empty paragraph, as the text of a new page is, says
 * "Start writing here." in the editor and only there (the style is this
 * script's own): the page's file holds nothing a visitor would read.
 */
function markBlank(el) {
  const p = el.children.length === 1 ? el.children[0] : null;
  el.classList.toggle('kiln-blank', !!p && p.tagName === 'P' && !el.textContent.trim() && [...p.children].every(c => c.tagName === 'BR'));
}

function decorateField(el, key) {
  if (el.tagName === 'IFRAME') return;   // a video or a map has a button of its own (video-map.js)
  if (el.hasAttribute(SOURCE_ATTR)) return;   // §4.3: data-kiln-source wins, on every decorate path
  markBlank(el);
  el.classList.add('kiln-field');
  el.title = fieldHint(key);
  reachable(el, restLabel(el, key));   // in the tab order, with a name (keyboard.js); taken off again before anything is published
  // A first baseline, so that there always is one (keys inside repeats stage
  // via their container, so they have none of their own). It is what the file
  // would hold, and it is taken again when the person begins (beginKey): the
  // page is still arriving now, and this copy must never be the one Undo shows.
  if (!el.closest('[data-cms-repeat]') && elementForKey(key) === el) takeBase(state, key, { html: baseHtml(el), attrs: readAttrs(el, ownStyle(el)) });
  // One click handler per element, however often it is decorated: a list that
  // is written again keeps its blocks, and a part can be made editable, un-made
  // and made editable again. The handler reads the field's name as it is now.
  if (decorated.has(el)) return;
  decorated.add(el);
  el.addEventListener('click', (e) => {
    const key = el.getAttribute('data-cms');
    if (!key) return;   // no longer editable: an ordinary part of the page again
    // Cmd/Ctrl+click on a link follows it even in edit mode.
    if ((e.metaKey || e.ctrlKey) && e.target.closest('a')) return;
    if (el.getAttribute('data-cms-attr') === 'src' && el.tagName === 'IMG') {
      e.preventDefault(); e.stopPropagation();
      imageToolbar(el, key);
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (state.active !== el) startEditing(el, key);
    // An image inside this rich-text field: open its size/remove popover right
    // here. The document-level fallback (init's IMG click listener) never sees
    // this click because of the stopPropagation above — which used to make
    // inline images un-resizable once their insert-time popover closed.
    if (state.active === el && e.target.tagName === 'IMG' && e.target !== el) inlineImgPopover(e.target);
  });
}

/**
 * The person begins to change a part: what Undo goes back to is what the part
 * holds now, unless a change to it is already waiting (baselines.js). `el` is
 * the field, or anything in a list.
 */
function beginKey(key, el) {
  const picture = el.tagName === 'IMG' && el.hasAttribute('data-cms');
  const list = el.closest('[data-cms-repeat]');
  if (list) {
    if (picture) beginOn(el);
    const k = list.getAttribute('data-cms-repeat');
    // Not while a field of the list is being typed in: that edit began with the list as it was.
    if (!state.pending.has(k) && !previewing.has(k) && !(state.active && list.contains(state.active))) state.undoBase.set(k, containerCleanHtml(list).innerHTML);
    return;
  }
  if (state.active === el || previewing.has(key)) return;
  takeBase(state, key, { html: baseHtml(el), attrs: readAttrs(el, ownStyle(el)) });
  if (picture) beginOn(el);   // from here on, a change to its size is the person's
}

/** A press anywhere on an editable part or a list, before any handler acts on it. */
function beginUnder(e) {
  const at = e.target instanceof Element ? e.target : null;
  if (!at || (state.active && state.active.contains(at)) || at.closest('#kiln-modal, #kiln-toolbar')) return;
  const add = at.closest('.kiln-repeat-add[data-kiln-add]');
  const list = add ? document.querySelector(`[data-cms-repeat="${CSS.escape(add.dataset.kilnAdd)}"]`) : at.closest('[data-cms-repeat]');
  if (list) { if (list.classList.contains('kiln-repeat')) beginKey(null, at.closest('img[data-cms]') || list); return; }
  const field = at.closest('[data-cms]');
  if (field && decorated.has(field) && field.hasAttribute('data-cms')) beginKey(field.getAttribute('data-cms'), field);
}
document.addEventListener('pointerdown', beginUnder, true);
document.addEventListener('pointerdown', () => { keyOpened = null; }, true);

// ─── The keyboard on the page's parts (keyboard.js) ──────────────────────────
// Tab reaches every part; Enter (or Space) opens it as a click does; Tab from
// an open box goes to its toolbar, then on to the next part; Esc leaves the
// box and the keyboard stays on it.

/** What a part is called when it is reached, from what it says now. */
function restLabel(el, key) {
  const picture = el.tagName === 'IMG';
  return partLabel(readableName(key), picture, picture ? el.getAttribute('alt') : (el.innerText ?? el.textContent));
}

/** A part the person has stopped typing in: a button with a name again. */
function atRest(el, key) {
  markBlank(el);
  if (isReachable(el)) reachable(el, restLabel(el, key || el.getAttribute('data-cms')));
}

/** A part from the content files, at rest: named the way its toolbar names it, and, when it is read-only, why. */
function sourceAtRest(el) {
  if (!isReachable(el)) return;
  const picture = el.tagName === 'IMG';
  const words = picture ? el.getAttribute('alt') : (el.innerText ?? el.textContent);
  const why = sourceLockWhy.get(el);
  if (el.classList.contains('kiln-source-locked') && why) reachable(el, lockedLabel(sourcePartName(el), picture, words, why));
  else reachable(el, partLabel(sourcePartName(el), picture, words));
}

/** What a part from the content files is called ("Title"), as its toolbar says it. */
function sourcePartName(el) {
  if (sourcePartNames.has(el)) return sourcePartNames.get(el);
  let parsed = null;
  try { const ref = el.getAttribute(SOURCE_ATTR); parsed = ref ? (state.sourceFields?.get(ref)?.parsed || parseSourceRef(ref)) : null; } catch { parsed = null; }
  const name = (parsed && sourceLabel(parsed)) ? sourceLabel(parsed).split(' · ')[0] : '';
  return name || (el.tagName === 'IMG' ? 'Picture' : 'This part');
}

/** A part from the content files is put in the tab order with a name (taken off again by stripFocus wherever a copy is made). */
function reachSource(el, name) {
  if (name) sourcePartNames.set(el, name);
  reachable(el, 'x');
  sourceAtRest(el);
}

/** True for an editable part of the page, of either kind, that the editor put in the tab order. */
function isPart(t) {
  return isReachable(t) && (t.hasAttribute('data-cms') || t.classList.contains('kiln-source-field'));
}

/** The part being typed in now, of either kind. */
function openPart() {
  return state.active || sourceActive?.el || null;
}

/** Back on a part from the content files once its box is put away, when the keyboard was there (as Esc does for an HTML part). */
function backToSourcePart(el) {
  if (!el?.isConnected || !isReachable(el)) return;
  sourceAtRest(el);
  const at = document.activeElement;
  if (!at || at === document.body || el.contains(at) || !at.isConnected) el.focus({ preventScroll: true });
}

/** The toolbar's controls the keyboard can stop at, in order. */
function toolItems(tb) {
  return [...tb.querySelectorAll('button, select, input')].filter(b => !b.disabled && b.getClientRects().length);
}

/** The first place Tab would reach after `box` and everything inside it (the toolbar aside). */
function tabAfter(box) {
  return [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
    .find(n => n.tabIndex >= 0 && n !== box && !box.contains(n) && !n.disabled && !n.closest('#kiln-toolbar')
      && (box.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) && n.getClientRects().length) || null;
}

function keyOnPart(e) {
  if (e.defaultPrevented || e.isComposing || document.getElementById('kiln-modal')) return;
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  const plainKey = !e.metaKey && !e.ctrlKey && !e.altKey;
  if ((e.key === 'Enter' || e.key === ' ') && plainKey && isPart(t) && t !== openPart() && !t.isContentEditable) {
    e.preventDefault(); e.stopPropagation();
    if (t.tagName === 'IMG') keyOpened = t;   // a picture from the content files opens once its file is read
    t.click();
    if (t.tagName === 'IMG') { const tb = document.getElementById('kiln-toolbar'); if (tb?._kilnFor === t) toolItems(tb)[0]?.focus(); }
    return;
  }
  const tb = document.getElementById('kiln-toolbar');
  const box = tb?._kilnFor;
  if (!box || !box.isConnected) {
    if (e.key === 'Tab' && plainKey && state.active && t === state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
    return;
  }
  const inTb = tb.contains(t);
  const onBox = t === box || (openPart() === box && box.contains(t));
  if (!inTb && !onBox) return;
  if (e.key === 'Escape' && tb._kilnPicture) {
    e.preventDefault(); e.stopPropagation();
    const alt = tb.querySelector('[data-act="alt"]');
    if (alt) alt.value = box.getAttribute('alt') || '';   // what was typed there is not kept
    const back = tb._kilnBack || box;
    tb._kilnLeave();
    back.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'Tab' && plainKey) {
    const items = toolItems(tb);
    if (onBox) {
      if (!e.shiftKey && items.length) {
        e.preventDefault();
        const sel = window.getSelection();
        tb._kilnRange = sel.rangeCount && box.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
        items[0].focus();
      } else if (e.shiftKey) tb._kilnLeave();   // the browser goes on to what is before the box
      return;
    }
    const at = items.indexOf(t);
    if (e.shiftKey && at === 0) { e.preventDefault(); backToBox(tb, box); }
    else if (!e.shiftKey && at === items.length - 1) {
      e.preventDefault();
      const next = tabAfter(box);
      tb._kilnLeave();
      (next || box).focus();
    }
    return;
  }
  if (inTb && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !t.matches('input, select, textarea')) {
    const items = toolItems(tb);
    const n = arrowStep(e.key, items.indexOf(t), items.length);
    if (n !== null) { e.preventDefault(); items[n].focus(); }
  }
}
document.addEventListener('keydown', keyOnPart, true);

/** Back from the toolbar into the open box, with the words that were selected still selected. */
function backToBox(tb, box) {
  (sourceActive?.el === box && sourceActive.surface ? sourceActive.surface : box).focus({ preventScroll: true });
  const r = tb?._kilnRange;
  if (r && openPart() === box && box.contains(r.startContainer)) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
}

// A part reached by the keyboard says what it holds now.
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!(t instanceof Element) || t === openPart() || !isPart(t)) return;
  if (t.hasAttribute('data-cms')) atRest(t); else sourceAtRest(t);
});

// The text toolbar's on/off buttons say whether they are on where the cursor is.
document.addEventListener('selectionchange', () => {
  const tb = document.getElementById('kiln-toolbar');
  if (!tb?._kilnFor || tb._kilnPicture || openPart() !== tb._kilnFor) return;
  for (const cmd of TOGGLES) {
    const b = tb.querySelector(`[data-cmd="${cmd}"]`);
    if (!b) continue;
    let on = false;
    try { on = document.queryCommandState(cmd); } catch { /* not known here */ }
    b.setAttribute('aria-pressed', String(!!on));
  }
});

/**
 * What hovering an editable part says: its name as a person reads it. The
 * owner, who gave the field its name, sees that name beside it.
 */
function fieldHint(key) {
  return mode === 'admin' ? `Edit: ${readableName(key)} (${key})` : `Edit: ${readableName(key)}`;
}

// ─── A tap on something that cannot be changed here (not-here.js) ────────────

/** Every editable part of the page, as findTwin reads them. */
function twinFields() {
  const out = [];
  for (const el of document.querySelectorAll('.kiln-field[data-cms]')) {
    if (isKilnChrome(el) || el.classList.contains('kiln-source-locked')) continue;
    const link = el.closest('a[href]');
    out.push({ el, key: el.getAttribute('data-cms'), list: el.closest('[data-cms-repeat]')?.getAttribute('data-cms-repeat') || null,
      words: el.tagName === 'IMG' ? '' : el.innerText, href: link ? link.href : null });
  }
  return out;
}

// What opens, switches or leads about the page: a press on it was for that.
const PAGE_TOOLS = 'nav, [data-cms-menu], [role="navigation"], [role="menu"], [role="menubar"], [role="button"], [role="tab"], [role="switch"], '
  + '[role="menuitem"], [role="option"], [role="slider"], [aria-expanded], [aria-haspopup], [aria-pressed], [data-toggle], [data-bs-toggle], [onclick], audio, video, iframe';

/** Whether the status line is free for a word about what was pressed: not over work under way, a failure, or another line's own button ("Removed. Undo"). */
function lineIsFree() {
  const line = document.getElementById('kiln-status');
  return !(/kiln-status--(?:saving|error)/.test(line.className) || (line.classList.contains('kiln-status--act') && !line.hidden && line.dataset.tag !== 'not-here'));
}

/**
 * A press on words or a picture that nobody has set up: said in the status
 * line, and offered there to whoever may make it editable. The button opens
 * the same question a pick of that part in make-editable mode does. Holds
 * nothing back.
 */
function sayNotSetUp(e, at) {
  if (!lineIsFree()) return;
  const picture = at.tagName === 'IMG';
  const range = document.createRange();
  const boxes = picture ? [at.getBoundingClientRect()] : [...at.childNodes].filter(n => n.nodeType === 3 && n.nodeValue.trim())
    .flatMap(n => { range.selectNodeContents(n); return [...range.getClientRects()]; });
  const sel = window.getSelection();
  const canMake = canMakeEditable();
  const el = canMake && (cfg.sandbox || (state.page?.path && state.page.text)) ? pickCandidate(at) : null;
  const marks = '[data-cms], [data-cms-repeat], [data-cms-menu], [data-kiln-source]';
  const says = setUpLine({ words: picture ? '' : at.innerText, picture, onIt: onWords(boxes, e.clientX, e.clientY),
    selecting: !!sel && !sel.isCollapsed && !!sel.toString().trim(), leaves: linkLeaves(at.closest('a[href]'), location.href),
    tool: !!at.closest(PAGE_TOOLS), canMake, target: !!el && !el.matches(marks) && !el.querySelector(marks), canEdit: !!document.querySelector('.kiln-field') });
  if (!says) return;
  setStatus(says.text, 'idle', { hold: 12000, tag: 'not-here',
    ...(says.make ? { action: { label: MAKE_LABEL, title: 'Choose how it can be changed', run: () => { if (el.isConnected && !state.active) makeDialog(el); } } } : {}) });
}

/**
 * A press on a part of the page that is not editable. Nothing happens to it
 * here. Where the editor can tell it shows the same thing as a part that can
 * be changed, the line says so and offers to go there; a link is held back
 * only then, and only when the very words are the same (Ctrl or ⌘ and a click
 * still follows it). An unmarked part of an editable block is said to be
 * that. A press on a picture was meant for the picture: when the line
 * explains why it cannot be changed here, the link around it (often a whole
 * card, often to another site in a new tab) is held back too, so the person
 * reads the line where they are. Words nobody has set up are said to be that
 * (sayNotSetUp), and a form the copy left with nowhere to send to is said to be
 * that (sayOldForm). Everything else is the page's own, as it was.
 */
function tapNotHere(e) {
  if (state.active || sourceActive || pickMode || e.metaKey || e.ctrlKey) return;
  const at = e.target instanceof Element ? e.target : null;
  if (!at || !document.getElementById('kiln-status') || document.documentElement.classList.contains('kiln-cmt-placing')) return;
  if (sayOldForm(e, at)) return;
  if (at.closest(KILN_CHROME) || at.closest('[data-cms], [data-kiln-source], input, textarea, select, button, label, summary, [contenteditable="true"]')) return;
  if (!document.querySelector('.kiln-field') && !canMakeEditable()) return;   // nothing on this page is this person's to change
  const picture = /^(IMG|PICTURE|VIDEO|CANVAS)$/.test(at.tagName) || !!at.closest('svg');
  // What was pressed: a picture, or an element with words of its own (not a whole section).
  const own = [...at.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
  const words = !picture && own ? at.innerText : '';
  if (!picture && !words) return;
  // An unmarked part of a block whose other parts are editable: said to be that. The page's own behaviour stays.
  if (at.closest('.kiln-repeat-item')) {
    if (picture && at.closest('a[href]')) { e.preventDefault(); e.stopPropagation(); }
    setStatus(notHereWords({ inBlock: true, picture }), 'idle', { hold: 9000 });
    return;
  }
  const link = at.closest('a[href]');
  const nav = !!at.closest('nav, header, footer, [role="navigation"], [role="menu"], [role="menubar"]');
  const twin = findTwin({ words, href: link ? link.href : null, nav }, twinFields());
  if (twin) {
    const where = twin.same === 'place' ? (twin.field.el.closest('.kiln-repeat-item') || twin.field.el) : twin.field.el;
    if (twin.same === 'words' || picture) {
      // The same words, where they can be changed (or a picture, pressed to change it): the person is sent there, not to wherever the link goes.
      e.preventDefault();
      e.stopPropagation();
    }
    setStatus(notHereWords({ same: twin.same, name: readableName(twin.field.key), list: twin.field.list ? readableName(twin.field.list) : null }), 'idle',
      { hold: 12000, tag: 'not-here', action: { label: 'Show me', title: 'Go to the part that can be changed', run: () => showChanged(where, 1600) } });
    return;
  }
  if (words || at.tagName === 'IMG') sayNotSetUp(e, at);
}
document.addEventListener('click', tapNotHere, true);

// ─── Repeatable blocks ───────────────────────────────────────────────────────

function setupRepeat(container, key) {
  container.classList.add('kiln-repeat');
  // Re-runnable: drop this list's add/options buttons from a previous setup.
  // They're matched by key, NOT by scope — for tables the add button is parked
  // AFTER the table, so a scope-only cleanup let them pile up on every undo.
  document.querySelectorAll(`.kiln-repeat-add[data-kiln-add="${CSS.escape(key)}"]`).forEach(n => n.remove());
  container.querySelectorAll(':scope > .kiln-repeat-add').forEach(n => n.remove());
  if (!state.undoBase.has(key)) state.undoBase.set(key, containerCleanHtml(container).innerHTML);
  [...container.children].forEach((item) => attachItemControls(container, key, item));
  renderTagPreview(container);   // show filter pills if any block is already tagged

  // A visible "+ Add" so adding a card/document doesn't depend on discovering
  // the hover controls. It clones the last block, ready to edit.
  const add = document.createElement('button');
  add.className = 'kiln-repeat-add';
  add.dataset.kilnAdd = key;
  add.textContent = '+ Add block';
  add.onclick = (e) => {
    e.stopPropagation();
    const last = [...container.children].filter(c => !c.classList.contains('kiln-repeat-add')).pop();
    if (!last) return;
    const clone = last.cloneNode(true);
    noteCopy(last, clone);   // published as the file has the block it was copied from
    clone.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, #kiln-toolbar').forEach(n => n.remove());
    clone.classList.remove('kiln-repeat-item');
    clone.querySelectorAll('[data-cms]').forEach(n => {
      n.classList.remove('kiln-field', 'kiln-editing', 'kiln-modified');
      n.removeAttribute('contenteditable');
    });
    if (add.parentElement === container) container.insertBefore(clone, add);
    else container.appendChild(clone);
    clone.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
    attachItemControls(container, key, clone);
    stageContainer(container, key);
    clone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    clone.classList.add('kiln-flash');
    setTimeout(() => clone.classList.remove('kiln-flash'), 1600);
    setStatus('Block added. Click its text to edit, then Publish', 'saved');
  };
  // Galleries and event lists are specialized repeats: adding gets a native
  // flow (multi-photo picker / structured event form) instead of clone-the-last.
  if (container.hasAttribute('data-kiln-gallery')) {
    // The visitor runtime (features.js) applies the thumbnail grid, but it
    // stands down during editing sessions — so the editor applies it itself,
    // or editors would see every photo full-size.
    container.classList.add('kiln-gallery-grid');
    applyGalleryThumb(container);
    add.textContent = '+ Add photos';
    add.onclick = (e) => { e.stopPropagation(); addGalleryPhotos(container, key, add); };
    const opts = document.createElement('button');
    opts.type = 'button';
    opts.className = 'kiln-repeat-add kiln-gallery-opts';
    opts.dataset.kilnAdd = key;
    opts.textContent = '⚙ Gallery options';
    opts.onclick = (e) => { e.stopPropagation(); galleryOptionsPanel(container, key); };
    container.appendChild(opts);
  } else if (container.hasAttribute('data-kiln-events')) {
    add.textContent = '+ Add event';
    add.onclick = (e) => { e.stopPropagation(); eventForm(container, key, null); };
  }

  // A <button> is not valid table content — for table-section repeats (e.g.
  // <tbody data-cms-repeat>) park the add button after the table itself so the
  // browser doesn't foster-parent it out of position.
  if (['TBODY', 'THEAD', 'TFOOT', 'TABLE', 'TR'].includes(container.tagName)) {
    const table = container.closest('table') || container;
    table.after(add);
  } else {
    container.appendChild(add);
  }
}

function attachItemControls(container, key, item) {
  if (item.hasAttribute('data-kiln-notice')) return;   // on a page whose whole body is a list
  if (item.querySelector(':scope > .kiln-item-ctl, :scope > .kiln-ctl-cell')) return;
  item.classList.add('kiln-repeat-item');
  const ctl = document.createElement('div');
  ctl.className = 'kiln-item-ctl';
  const isEvents = container.hasAttribute('data-kiln-events');
  ctl.innerHTML = `<button title="Move up">↑</button><button title="Move down">↓</button>`
    + `<button title="Duplicate this block">＋</button>`
    + (isEvents ? '<button title="Edit event details (date, time, location…)">📅</button>' : '')
    + `<button title="Tags: visitors get filter buttons for tagged lists">🏷</button>`
    + `<button title="Remove this block">✕</button>`;
  // A block is often a link (a product card that opens its page). Pressing one
  // of its buttons must not follow that link too: stopping the click on its
  // way up does not stop the browser from opening the address.
  ctl.addEventListener('click', (e) => e.preventDefault(), true);
  const btns = ctl.querySelectorAll('button');
  const [up, down, dup] = btns;
  const evBtn = isEvents ? btns[3] : null;
  const tagBtn = btns[isEvents ? 4 : 3];
  const del = btns[btns.length - 1];
  if (evBtn) evBtn.onclick = (e) => { e.stopPropagation(); eventForm(container, key, item); };
  tagBtn.onclick = (e) => { e.stopPropagation(); editItemTags(container, key, item); };
  const realSiblings = () => [...container.children].filter(c => !c.classList.contains('kiln-repeat-add'));
  up.onclick = (e) => {
    e.stopPropagation();
    const prev = item.previousElementSibling;
    if (prev && !prev.classList.contains('kiln-repeat-add')) {
      container.insertBefore(item, prev);
      stageContainer(container, key);
    }
  };
  down.onclick = (e) => {
    e.stopPropagation();
    const sibs = realSiblings();
    const next = item.nextElementSibling;
    if (next && sibs.includes(next)) {
      container.insertBefore(next, item);
      stageContainer(container, key);
    }
  };
  dup.onclick = (e) => {
    e.stopPropagation();
    const clone = item.cloneNode(true);
    noteCopy(item, clone);   // published as the file has the block it was copied from
    clone.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, #kiln-toolbar').forEach(n => n.remove());
    clone.classList.remove('kiln-repeat-item');
    clone.querySelectorAll('[data-cms]').forEach(n => {
      n.classList.remove('kiln-field', 'kiln-editing', 'kiln-modified');
      n.removeAttribute('contenteditable');
    });
    item.after(clone);
    clone.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
    attachItemControls(container, key, clone);
    stageContainer(container, key);
  };
  del.onclick = (e) => {
    e.stopPropagation();
    if (realSiblings().length <= 1) { setStatus('A list keeps at least one block. Change this one instead.', 'error'); return; }
    // No question first: the block is gone at once, and one press brings it
    // back, as "Published. Undo" does for a publish. (The browser's own box
    // used to ask here, and told people the way back was to leave the page.)
    closeItemControls();          // it comes back with its buttons folded away, as it was found
    item.remove();
    keepAside(container, item);   // Undo puts this very block back
    stageContainer(container, key);
    setStatus('Removed.', 'saved', { hold: removedHold(), tag: 'removed', action: { label: 'Undo', title: 'Put the block back', run: undoEdit } });
  };
  // Phones: five thumb-sized buttons on every card buries the page under
  // controls, and on a two-column grid they would not even fit. There each
  // block shows one "more" button, and its bar opens on a tap — one bar at a
  // time. (Added after the buttons above were picked out by position; the
  // stylesheet hides it on desktop, where the bar appears on hover.)
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'kiln-ctl-more';
  more.title = 'Block options';
  more.setAttribute('aria-label', 'Block options');
  more.setAttribute('aria-expanded', 'false');
  more.textContent = '⋯';
  more.onclick = (e) => {
    e.stopPropagation(); e.preventDefault();
    const open = !ctl.classList.contains('kiln-ctl-open');
    closeItemControls();
    ctl.classList.toggle('kiln-ctl-open', open);
    // A row of its own under the block's words, unless the block lays its
    // children out side by side on one line: a full-width row would crush them.
    const cs = getComputedStyle(item);
    const oneLine = /flex/.test(cs.display) && !cs.flexDirection.startsWith('column') && cs.flexWrap === 'nowrap';
    ctl.classList.toggle('kiln-ctl-flow', open && item.tagName !== 'TR' && !oneLine);
    // In a block that stacks its children (a column), a 100% basis is 100% of
    // the block's HEIGHT: the bar ran far below the block, over the next one.
    ctl.classList.toggle('kiln-ctl-col', open && /flex/.test(cs.display) && cs.flexDirection.startsWith('column'));
    more.setAttribute('aria-expanded', String(open));
    if (open) showOpenedBar(ctl);
  };
  ctl.prepend(more);
  // A <div> is not valid inside <tr> — anchor the controls in the row's last
  // cell instead so table rows get working move/duplicate/remove buttons too.
  if (item.tagName === 'TR') {
    // Never put controls inside a cell — the last cell is usually an editable
    // field, so the buttons would cover the text being typed and their glyphs
    // (↑↓＋🏷✕) would be swept into the committed value. A dedicated cell keeps
    // them out of every field; containerCleanHtml strips it before staging.
    const cell = document.createElement('td');
    cell.className = 'kiln-ctl-cell';
    cell.appendChild(ctl);
    item.appendChild(cell);
  } else {
    item.appendChild(ctl);
  }

  // Drag to reorder (↑↓ still work; this is for mouse users)
  let order = null;
  item.draggable = true;
  item.addEventListener('dragstart', (e) => {
    if (state.active) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move';
    item.classList.add('kiln-dragging');
    order = [...container.children];
  });
  // The blocks change places while one is dragged, so the order they are left in is what waits for Publish,
  // wherever the mouse was let go: also in the gap between two blocks, where nothing is "dropped on".
  item.addEventListener('dragend', () => {
    item.classList.remove('kiln-dragging');
    const now = [...container.children], was = order;
    order = null;
    if (was && (was.length !== now.length || was.some((el, i) => el !== now[i]))) stageContainer(container, key);
  });
  item.addEventListener('dragover', (e) => {
    e.preventDefault();
    const dragging = container.querySelector('.kiln-dragging');
    if (!dragging || dragging === item) return;
    const r = item.getBoundingClientRect();
    const before = (e.clientY - r.top) < r.height / 2;
    container.insertBefore(dragging, before ? item : item.nextSibling);
  });
  item.addEventListener('drop', (e) => e.preventDefault());   // kept in dragend, which follows
}

/**
 * A block's opened buttons, where they can be seen and pressed (phones). They
 * take a row at the foot of their block, and on a tall block that is a long
 * way from the "more" button: under the editor's own buttons along the bottom
 * of the screen, or below the screen, where the tap seemed to do nothing. The
 * page moves just far enough to show them (in-view.js), and stays where it is
 * when they already show.
 */
function showOpenedBar(ctl) {
  const r = ctl.getBoundingClientRect();
  if (!r.width || !r.height) return;
  // What the editor keeps on the screen while the page scrolls: fixed there, or
  // inside something that is. (The guide's first tip rides the page instead.)
  const stays = (el) => { for (let n = el; n && n !== document.documentElement; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return true; return false; };
  const own = [...document.querySelectorAll('#kiln-fab-wrap, #kiln-quick, #kiln-sandbox-banner, #kiln-topbar, #kiln-status, #kiln-toolbar, #kiln-guide')]
    .filter(stays).map(el => el.getBoundingClientRect()).filter(b => b.width && b.height).map(b => ({ top: b.top, bottom: b.bottom }));
  const covered = coveredBy(own, window.innerHeight);
  covered.top = Math.max(covered.top, siteBarsBottom());   // and the site's own bar at the top
  const by = nudge({ top: r.top, bottom: r.bottom }, window.innerHeight, covered);
  if (by) window.scrollBy({ top: by, behavior: 'smooth' });
}

/** Fold every block's control bar back to its "more" button (phones). */
function closeItemControls() {
  document.querySelectorAll('.kiln-item-ctl.kiln-ctl-open').forEach((c) => {
    c.classList.remove('kiln-ctl-open', 'kiln-ctl-flow', 'kiln-ctl-col');
    c.querySelector('.kiln-ctl-more')?.setAttribute('aria-expanded', 'false');
  });
}
// A tap anywhere else folds an open bar away. Capture phase: a tap on a field
// is stopped by the field's own handler before it could bubble up to here.
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('.kiln-item-ctl')) closeItemControls();
}, true);
// On an iPhone a tap on plain words or on empty space makes no click at all:
// Safari only clicks what looks clickable. So there the bar stayed open until
// a button or a field was tapped. A finger put down and lifted in the same
// place is a tap wherever it lands; a swipe to scroll is not.
let tapFrom = null;
document.addEventListener('pointerdown', (e) => {
  tapFrom = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY };
}, true);
document.addEventListener('pointerup', (e) => {
  const from = tapFrom;
  tapFrom = null;
  if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) return;
  // A button gets its click, and the bar folds then. Folding it now moves the page under the finger, and Safari
  // gave the click to what had come to lie there: Undo did nothing.
  if (!e.target.closest?.('.kiln-item-ctl, button:not(:disabled), a[href], input, select, textarea, [role="button"]')) closeItemControls();
}, true);

/** Comma-tags on a repeat block → visitors get automatic filter pills. */
function editItemTags(container, key, item) {
  const cur = item.getAttribute('data-kiln-tags') || '';
  const m = modal(`
    <h3>Tags for this block</h3>
    <p class="kiln-dim">Comma-separated, e.g. <code>new, used, upcoming</code>. As soon as any block
    in this list has tags, visitors see filter buttons above the list: “All” plus one per tag.</p>
    <label>Tags <input type="text" id="kiln-tags-in" value="${escapeHtml(cur)}" placeholder="new, used, upcoming"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-tags-go">Save tags</button>
    </div>`);
  m.querySelector('#kiln-tags-go').onclick = () => {
    const v = m.querySelector('#kiln-tags-in').value.split(',').map(s => s.trim()).filter(Boolean).join(', ');
    if (v) item.setAttribute('data-kiln-tags', v);
    else item.removeAttribute('data-kiln-tags');
    stageContainer(container, key);
    renderTagPreview(container);   // pills appear/update immediately
    m.remove();
    setStatus(v ? `Tagged “${v}”. Filter buttons preview above the list. Publish to make them live for visitors.` : 'Tags removed. Publish to make it live', 'saved');
  };
}

/**
 * Live preview of the visitor-side filter pills while editing. Real visitors get
 * these from kiln-features.js after publish; the editor (and every always-editing
 * demo visitor) needs to SEE them appear the moment a block is tagged, so we
 * render an editor-owned bar here. It sits OUTSIDE the repeat container, so
 * stageContainer never captures it, and it's rebuilt on every tag change.
 */
function renderTagPreview(container) {
  const anchor = container.closest('table') || container;
  const parent = anchor.parentElement;
  if (!parent) return;
  const existing = parent.querySelector(':scope > .kiln-filterbar-preview');
  const items = [...container.children].filter(c => !c.classList.contains('kiln-repeat-add'));
  const tags = [];
  for (const it of items) for (const t of (it.getAttribute('data-kiln-tags') || '').split(',').map(s => s.trim()).filter(Boolean)) {
    if (!tags.includes(t)) tags.push(t);
  }
  if (!tags.length) { existing?.remove(); return; }
  const bar = existing || document.createElement('div');
  bar.className = 'kiln-filterbar-preview';
  bar.innerHTML = `<span class="kiln-fp-label">Filter preview</span>`;
  const mk = (label, tag) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'kiln-fp-pill'; b.textContent = label;
    if (tag === null) b.classList.add('kiln-fp-on');
    b.onclick = (e) => {
      e.stopPropagation();
      bar.querySelectorAll('.kiln-fp-pill').forEach(p => p.classList.remove('kiln-fp-on'));
      b.classList.add('kiln-fp-on');
      for (const it of items) {
        const mine = (it.getAttribute('data-kiln-tags') || '').split(',').map(s => s.trim());
        it.style.display = (!tag || mine.includes(tag)) ? '' : 'none';
      }
    };
    return b;
  };
  bar.appendChild(mk('All', null));
  tags.forEach(t => bar.appendChild(mk(t, t)));
  if (!existing) parent.insertBefore(bar, anchor);
}

/** Gallery repeats get a native multi-photo picker instead of clone-the-last-block. */
/** Gallery thumbnail size lives on the container as data-kiln-thumb (px). */
function applyGalleryThumb(container) {
  const t = parseInt(container.getAttribute('data-kiln-thumb'), 10);
  if (t) container.style.setProperty('--kiln-thumb', t + 'px');
  else container.style.removeProperty('--kiln-thumb');
}

function galleryOptionsPanel(container, key) {
  const cur = parseInt(container.getAttribute('data-kiln-thumb'), 10) || 180;
  const SIZES = [
    { v: 120, label: 'Small', hint: 'more photos per row' },
    { v: 180, label: 'Medium', hint: 'the default' },
    { v: 260, label: 'Large', hint: 'fewer, bigger thumbnails' },
  ];
  const m = modal(`
    <h3>Gallery options</h3>
    <p class="kiln-dim">Photos always show as a grid of thumbnails. Visitors click one to open it
    full-screen with next/previous arrows.</p>
    <div class="kiln-roles">
      ${SIZES.map(s => `<label class="kiln-role"><input type="radio" name="kiln-gal-thumb" value="${s.v}" ${s.v === cur ? 'checked' : ''}>
        <span><strong>${s.label} thumbnails</strong><br><small>${s.hint}</small></span></label>`).join('')}
    </div>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-gal-go">Apply</button>
    </div>`);
  m.querySelector('#kiln-gal-go').onclick = () => {
    // A hand-set data-kiln-thumb (e.g. 200) matches no preset, so nothing is
    // checked — fall back to the current value instead of dereferencing null.
    const checked = m.querySelector('input[name="kiln-gal-thumb"]:checked');
    const v = checked ? checked.value : String(cur);
    container.setAttribute('data-kiln-thumb', v);
    applyGalleryThumb(container);
    if (!cfg.sandbox) stagePending(key, { attrs: { 'data-kiln-thumb': v } });
    m.remove();
    setStatus(cfg.sandbox ? 'Thumbnail size changed' : 'Thumbnail size changed. Publish to make it live', 'saved');
  };
}

/**
 * The folder a picture put at `el` goes in. On a members page that is members/files/, where a document goes too, so
 * only members can open it. The header, the footer and the menu are on the public pages as well, so theirs is not.
 */
function picturesAt(el) {
  const shared = el instanceof Element && el.closest('header, footer, nav, [data-cms-partial]');
  return inMembersArea(location.pathname) && !shared ? 'members/files' : 'assets/uploads';
}

function addGalleryPhotos(container, key, add) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = async () => {
    const files = [...input.files];
    if (!files.length) return;
    // One that cannot be read does not take the others with it: those that are in the gallery wait for Publish.
    let added = 0, tooBig = '';
    const failed = [];
    for (let i = 0; i < files.length; i++) {
      try {
        setStatus(`Uploading photo ${i + 1}/${files.length}…`, 'saving');
        const scaled = await downscale(files[i]);
        const fig = document.createElement('figure');
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        if (cfg.sandbox) {
          const no = tooBigForDemo(scaled.blob.size);
          if (no) { tooBig = no; failed.push(files[i].name); continue; }
          img.src = `data:${scaled.type};base64,${scaled.base64}`;
        } else {
          const slug = files[i].name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'photo';
          const name = `${slug}-${Date.now().toString(36)}-${i}.${scaled.ext}`;
          const at = picturesAt(container);
          const repoPath = (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${at}/${name}`;
          stageBinary(repoPath, scaled.base64);   // committed with Publish, not now
          img.src = URL.createObjectURL(scaled.blob);
          img.setAttribute('data-kiln-src', `/${at}/${name}`);
        }
        const cap = document.createElement('figcaption');
        cap.setAttribute('data-cms', 'gallery_caption');
        markGalleryPhoto(img);
        fig.appendChild(img);
        fig.appendChild(cap);
        if (add.parentElement === container) container.insertBefore(fig, add);
        else container.appendChild(fig);
        decorateField(img, 'gallery_photo');
        decorateField(cap, 'gallery_caption');
        attachItemControls(container, key, fig);
        added++;
      } catch (err) {
        console.error('[kiln] gallery upload', files[i].name, err);
        failed.push(files[i].name);
      }
    }
    if (added) stageContainer(container, key);
    const said = added ? `${added} photo${added > 1 ? 's' : ''} added. Publish to put ${added > 1 ? 'them' : 'it'} live` : '';
    if (!failed.length) setStatus(said, 'saved');
    else setStatus(`${said && `${said}. `}Not added: ${failed.map((n) => `“${n}”`).join(', ')}. ${tooBig || 'This browser cannot open that kind of picture, or it is too big.'}`, 'error', { hold: 12000 });
  };
  input.click();
}

/** The day after `date` (YYYY-MM-DD). */
const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);

/** Structured add/edit for events: a new one is written as Kiln's own block, and one that is there is changed where it stands. */
function eventForm(container, key, item) {
  const cur = { title: '', date: '', start: '', end: '', loc: '', link: '', desc: '' };
  if (item) {
    const times = item.querySelectorAll('time[datetime]');
    const dt = times[0]?.getAttribute('datetime') || '';
    cur.date = dt.slice(0, 10);
    cur.start = dt.slice(11, 16);
    cur.end = (times[1]?.getAttribute('datetime') || '').slice(11, 16);
    cur.title = item.querySelector('.kiln-ev-title, h1, h2, h3, h4')?.textContent.trim() || '';
    cur.loc = item.querySelector('.kiln-ev-loc')?.textContent.trim() || '';
    cur.link = item.querySelector('a.kiln-ev-link')?.getAttribute('href') || '';
    cur.desc = item.querySelector('.kiln-ev-desc')?.textContent.trim() || '';
  }
  const m = modal(`
    <h3>${item ? 'Edit event' : 'New event'}</h3>
    <label>Title <input type="text" id="kiln-ev-title" value="${escapeHtml(cur.title)}" placeholder="What's happening?"></label>
    <div class="kiln-2col">
      <label>Date <input type="date" id="kiln-ev-date" value="${cur.date}"></label>
      <label>Start time <input type="time" id="kiln-ev-start" value="${cur.start}"></label>
    </div>
    <div class="kiln-2col">
      <label>End time (optional) <input type="time" id="kiln-ev-end" value="${cur.end}"></label>
      <label>Location <input type="text" id="kiln-ev-loc" value="${escapeHtml(cur.loc)}" placeholder="Where?"></label>
    </div>
    <label>Link (optional: tickets, Zoom, details) <input type="text" id="kiln-ev-link" value="${escapeHtml(cur.link)}" placeholder="https://…"></label>
    <label>Details (optional) <input type="text" id="kiln-ev-desc" value="${escapeHtml(cur.desc)}"></label>
    <p class="kiln-np-step" id="kiln-ev-status" role="status"></p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-ev-go">${item ? 'Save event' : 'Add event'}</button>
    </div>`);
  m.querySelector('#kiln-ev-go').onclick = () => {
    const v = (id) => m.querySelector('#kiln-ev-' + id).value.trim();
    const title = v('title'), date = v('date'), start = v('start');
    // Something is missing: say what, and put the cursor there. It used to do nothing at all.
    const lacks = missingEvent({ title, date });
    if (lacks) {
      m.querySelector('#kiln-ev-status').textContent = lacks.say;
      m.querySelector('#kiln-ev-' + lacks.at).focus();
      return;
    }
    const startIso = `${date}T${start || '00:00'}`;
    // No start time → an all-day event. Emit a DATE-ONLY datetime so the visitor
    // calendar renders it as all-day; a "…T00:00" value would show a bogus
    // "12:00 AM" chip (features.js only treats date-only values as all-day).
    const startAttr = start ? startIso : date;
    // An evening that ends after midnight ends on the next day.
    const endIso = v('end') ? `${start && v('end') < start ? nextDay(date) : date}T${v('end')}` : '';
    const locale = writtenIn(document.documentElement.lang, navigator.language);
    const dateLabel = daySaid(startIso, { locale });
    const timeLabel = (iso) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const when = `<time datetime="${startAttr}">${escapeHtml(dateLabel)}${start ? ' · ' + escapeHtml(timeLabel(startIso)) : ''}</time>`
      + (endIso ? ` – <time datetime="${endIso}">${escapeHtml(timeLabel(endIso))}</time>` : '');
    const link = v('link') ? safeUrl(fullAddress(v('link'))) : '';
    const lines = {
      loc: `<p class="kiln-ev-loc" data-cms="ev_loc">${escapeHtml(v('loc'))}</p>`,
      desc: `<p class="kiln-ev-desc" data-cms="ev_desc">${escapeHtml(v('desc'))}</p>`,
      link: `<p><a class="kiln-ev-link" href="${escapeHtml(link)}">More info →</a></p>`,
    };
    const html = `
      <h3 class="kiln-ev-title" data-cms="ev_title">${escapeHtml(title)}</h3>
      <p class="kiln-ev-when">${when}</p>
      ${v('loc') ? lines.loc : ''}
      ${v('desc') ? lines.desc : ''}
      ${link ? lines.link : ''}`;
    let target = item;
    if (!target) {
      target = document.createElement('article');
      target.className = 'kiln-event';
      // Insert in date order among existing events (list view shows DOM order).
      const startDate = new Date(startIso);
      const siblings = [...container.children].filter(c => !c.classList.contains('kiln-repeat-add'));
      const after = siblings.find(s => {
        const t = s.querySelector('time[datetime]');
        return t && new Date(t.getAttribute('datetime')) > startDate;
      });
      if (after) container.insertBefore(target, after);
      else {
        const add = [...container.children].find(c => c.classList?.contains('kiln-repeat-add'));
        if (add) container.insertBefore(target, add); else container.appendChild(target);
      }
    }
    // An event that is there keeps everything the form does not ask about (a poster, a price): only what was changed
    // in the form is changed in it.
    if (item) {
      const find = (sel) => target.querySelector(sel), at = { title: '.kiln-ev-title, h1, h2, h3, h4', loc: '.kiln-ev-loc', desc: '.kiln-ev-desc' };
      const add = (piece, ...after) => {
        const el = document.createRange().createContextualFragment(piece).firstElementChild;
        const prev = after.map(find).find(Boolean)?.closest('p, h1, h2, h3, h4');
        if (prev && target.contains(prev)) prev.after(el); else target.append(el);
      };
      // Another element in its place: one the file has is published with the file's own attributes (file-state.js).
      const fresh = (el, name, value) => {
        const to = el.cloneNode(true);
        to.setAttribute(name, value);
        el.replaceWith(to);
        return to;
      };
      // Words of the site's own that carry no name yet are given one, so the change is found in the file; and they are
      // written inside a link that holds them all, not over it.
      const write = (el, words, name) => {
        let to = el;
        while (to.textContent.trim() && to.children.length === 1 && to.firstElementChild.textContent.trim() === to.textContent.trim()) to = to.firstElementChild;
        to.textContent = words;
        if (!el.closest('[data-cms]') && !el.querySelector('[data-cms]')) el.setAttribute('data-cms', name);
      };
      if (title !== cur.title) { const h = find(at.title); if (h) write(h, title, 'ev_title'); else target.insertAdjacentHTML('afterbegin', `<h3 class="kiln-ev-title" data-cms="ev_title">${escapeHtml(title)}</h3>`); }
      if (date !== cur.date || start !== cur.start || v('end') !== cur.end) {
        const line = find('.kiln-ev-when'), times = target.querySelectorAll('time[datetime]');
        if (line) line.innerHTML = when;
        else if (times.length && !endIso === !times[1]) {   // the site's own way of writing it: the two times are changed where they stand
          const was = timeInFile(key, times[0].getAttribute('datetime')) || times[0].textContent, day = daySaid(startIso, { locale, was, wasAt: cur.date && `${cur.date}T12:00` });
          fresh(times[0], 'datetime', startAttr).textContent = `${day}${start && (start !== cur.start || showsHour(was)) ? ' · ' + timeLabel(startIso) : ''}`;
          if (endIso) fresh(times[1], 'datetime', endIso).textContent = timeLabel(endIso);
        } else {
          times.forEach((t) => t.remove());
          add(`<p class="kiln-ev-when">${when}</p>`, at.title);
        }
      }
      for (const [name, ...after] of [['loc', '.kiln-ev-when', at.title], ['desc', '.kiln-ev-loc', '.kiln-ev-when', at.title]]) {
        if (v(name) === cur[name]) continue;
        const el = find(at[name]);
        if (!v(name)) el?.remove(); else if (el) write(el, v(name), `ev_${name}`); else add(lines[name], ...after);
      }
      if (v('link') !== cur.link) {
        const a = find('a.kiln-ev-link');
        if (a && link) fresh(a, 'href', link);
        else if (a) { const p = a.parentElement; a.remove(); if (p !== target && p.tagName === 'P' && !p.textContent.trim() && !p.children.length) p.remove(); }
        else if (link) add(lines.link, '.kiln-ev-desc', '.kiln-ev-loc', '.kiln-ev-when', at.title);
      }
    } else target.innerHTML = html;
    target.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
    attachItemControls(container, key, target);
    stageContainer(container, key);
    m.remove();
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('kiln-flash');
    setTimeout(() => target.classList.remove('kiln-flash'), 1600);
    setStatus(`Event ${item ? 'updated' : 'added'}. Publish to make it live`, 'saved');
  };
}

/** Stage a repeat container's full cleaned innerHTML as one pending edit. */
/** A repeat container's content with every Kiln editing artifact stripped —
 *  the exact HTML that staging/publishing would write for it. */
function containerCleanHtml(container) {
  // As the file has each block, plus what the editor changed: not what the
  // site's own scripts have done to it since the page opened (file-state.js).
  const copy = container.cloneNode(true);
  fileTrue(copy, container);
  return cleanBlocks(copy);
}

/**
 * Note, for every list on the page, what the page's file says of its blocks.
 * Run whenever the file is read: when editing starts, and after each publish
 * and each undo of one, when the file has just become what was published.
 */
function noteFileLists() {
  for (const list of document.querySelectorAll('[data-cms-repeat]')) {
    if (isKilnChrome(list)) continue;
    const f = state.fields.fields.get(list.getAttribute('data-cms-repeat'));
    if (f?.inner) noteList(list, state.page.text.slice(f.inner.start, f.inner.end));
  }
}

/** How the page's file words a time in a list, by its `datetime`: a site's own script may have written over it ("in 3 days"). */
function timeInFile(key, at) {
  const f = state.fields?.fields.get(key);
  if (!at || !f?.inner) return '';
  const box = document.createElement('template');   // inert: nothing in it loads or runs
  box.innerHTML = state.page.text.slice(f.inner.start, f.inner.end);
  const said = new Set([...box.content.querySelectorAll('time[datetime]')].filter((t) => t.getAttribute('datetime') === at).map((t) => t.textContent.trim()));
  return said.size === 1 ? [...said][0] : '';
}

/** The fields of this page that are not in a list, once each. */
function loneFields() {
  const seen = new Set(), out = [];
  for (const el of document.querySelectorAll('[data-cms]')) {
    const key = el.getAttribute('data-cms');
    if (seen.has(key) || isKilnChrome(el) || el.hasAttribute(SOURCE_ATTR) || el.closest('[data-cms-repeat]')) continue;
    seen.add(key);
    out.push([key, el]);
  }
  return out;
}

/**
 * The same for every field that is not in a list: what the file says is
 * inside it. A field with a change waiting, or being typed in, keeps what was
 * noted for it: that is what its change is measured against.
 */
function noteFileFields() {
  for (const [key, el] of loneFields()) {
    if (state.pending.has(key) || state.active === el) continue;
    const f = state.fields.fields.get(key);
    if (f?.inner) noteInside(el, state.page.text.slice(f.inner.start, f.inner.end));
    else if (f?.range && el.tagName === 'IMG') noteOwn(el, state.page.text.slice(f.range.start, f.range.end));
  }
}

/** What the file says of a picture that is a field: its own tag, as the file has it. */
function noteOwn(el, tagHtml, style) {
  const t = document.createElement('template');
  t.innerHTML = tagHtml;
  const as = t.content.firstElementChild;
  if (!as || as.tagName !== el.tagName) return;
  if (style !== undefined) { if (style) as.setAttribute('style', style); else as.removeAttribute('style'); }
  noteAs(el, as.cloneNode(false));
}

/**
 * The demo has no repository. Its "file" is the page as the site serves it
 * (read once), or, for a part this visitor has published in the demo, what
 * that publish holds.
 */
let servedPage = null;
async function readServedPage() {
  try {
    if (!servedPage) {
      const res = await fetch(location.pathname + location.search);
      if (!res.ok) return null;
      const text = await res.text();
      servedPage = { text, fields: indexHtml(text).fields };
    }
  } catch { return null; }   // the page could not be read again: parts are published as they are on the page, as before
  return servedPage;
}
async function noteSandboxLists() {
  if (!await readServedPage()) return;
  const mine = sandboxStore().pages?.[sandboxPath()] || {};
  for (const list of document.querySelectorAll('[data-cms-repeat]')) {
    if (isKilnChrome(list)) continue;
    const key = list.getAttribute('data-cms-repeat');
    const f = servedPage.fields.get(key);
    const html = mine[key]?.html ?? (f?.inner ? servedPage.text.slice(f.inner.start, f.inner.end) : null);
    if (html == null || !noteList(list, html)) continue;
    // What Undo goes back to is the list as the file has it, too.
    if (!state.pending.has(key)) state.undoBase.set(key, containerCleanHtml(list).innerHTML);
  }
  for (const [key, el] of loneFields()) {
    if (state.pending.has(key) || state.active === el) continue;
    const f = servedPage.fields.get(key);
    const html = mine[key]?.html ?? (f?.inner ? servedPage.text.slice(f.inner.start, f.inner.end) : null);
    if (html != null && noteInside(el, html)) takeBase(state, key, { html: baseHtml(el) });
    if (!f?.inner && f?.range && el.tagName === 'IMG') {
      noteOwn(el, servedPage.text.slice(f.range.start, f.range.end), mine[key]?.attrs?.style);
      takeBase(state, key, { attrs: readAttrs(el, ownStyle(el)) });
    }
  }
}

/**
 * A demo an earlier editor stored. That editor kept a field's HTML as it was
 * on the page, with what the site's scripts had put on it: a headline could
 * be stored at the start of its entrance animation, which is invisible, and
 * was then shown that way at every visit. Once per page, before anything
 * stored is put on the page, each stored field (and what the demo's History
 * holds of it) is read as the page's file would have it.
 */
async function healSandboxStore() {
  const path = sandboxPath();
  if (sandboxWasEmpty || sandboxStore()._asFile?.[path]) return;
  // Not for long: on a line too slow to read the page again, the demo opens as it was stored.
  if (!await Promise.race([readServedPage(), new Promise(resolve => setTimeout(() => resolve(null), 2500))])) return;
  const s = sandboxStore();
  const mend = (key, html) => {
    const el = elementForKey(key), f = servedPage.fields.get(key);
    if (!el || el.getAttribute('data-cms') !== key || el.closest('[data-cms-repeat]') || !f?.inner || typeof html !== 'string') return html;
    return asFileHtml(el, html, servedPage.text.slice(f.inner.start, f.inner.end));
  };
  for (const [key, v] of Object.entries(s.pages?.[path] || {})) if (v && typeof v.html === 'string') v.html = mend(key, v.html);
  for (const entry of s.history?.[path] || []) {
    for (const [key, was] of Object.entries(entry.before || {})) if (typeof was?.html === 'string') was.html = mend(key, was.html);
  }
  s._asFile = { ...(s._asFile || {}), [path]: 1 };
  sandboxSave(s);
}

/** The same, on a detached copy, in place. */
function cleanBlocks(clone) {
  clone.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, #kiln-toolbar, .kiln-repeat-add').forEach(n => n.remove());
  clone.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
  stripFocus(clone);   // the tabindex, role and name the editor gave each part for the keyboard
  clone.querySelectorAll('.kiln-field, .kiln-editing, .kiln-modified, .kiln-repeat-item, .kiln-row-editing, .kiln-flash, .kiln-dragging, .kiln-blank').forEach(n => {
    n.classList.remove('kiln-field', 'kiln-editing', 'kiln-modified', 'kiln-repeat-item', 'kiln-row-editing', 'kiln-flash', 'kiln-dragging', 'kiln-blank');
    if (n.getAttribute('class') === '') n.removeAttribute('class');
    if (n.hasAttribute('data-cms')) n.removeAttribute('title');
    n.removeAttribute('draggable');
  });
  // Any leftover Kiln scope-note title (set on non-decorated out-of-scope nodes).
  clone.querySelectorAll('[title="Not in your editing scope"]').forEach(n => n.removeAttribute('title'));
  clone.querySelectorAll('img[data-kiln-src]').forEach(img => {
    img.setAttribute('src', img.getAttribute('data-kiln-src'));
    img.removeAttribute('data-kiln-src');
  });
  return clone;
}

/** A detached copy of a list, left the way its HTML is staged: cleaned, then sanitized. */
function tidyBlocks(box) {
  cleanBlocks(box);
  DOMPurify.sanitize(box, { ...CONTAINER_SANITIZE, IN_PLACE: true });
}

/** A cleaned copy of a list, sanitized as it is staged; null when sanitizing flattened its blocks. */
function stagedListHtml(clone) {
  // Sanitize the cloned NODE in place rather than round-tripping through a
  // string: DOMPurify's string mode re-parses the fragment in <body> context,
  // where the HTML parser itself drops table tags (<tr>, <td>…) before the
  // allowlist is even consulted — that's what flattened a customer's
  // <tbody data-cms-repeat> schedule. IN_PLACE keeps the real tree.
  const hadChildren = clone.children.length;
  DOMPurify.sanitize(clone, { ...CONTAINER_SANITIZE, IN_PLACE: true });
  return hadChildren && !clone.children.length ? null : clone.innerHTML;
}

/**
 * One block as the editor would write it by itself, with its parts
 * (list-as-file.js says what each is). `el` is a detached, cleaned element.
 * Null when cleaning does not keep the block's own element.
 */
function readBlock(el) {
  const before = el.outerHTML;
  const box = document.createElement('div');
  box.appendChild(el);
  DOMPurify.sanitize(box, { ...CONTAINER_SANITIZE, IN_PLACE: true });
  if (box.childNodes.length !== 1 || box.children.length !== 1) return null;
  const root = box.firstElementChild;
  const plainOf = (e) => (e === root || e.hasAttribute('data-cms') ? null : plainPart(e.localName, (name) => e.getAttribute(name)));
  const els = [root], plain = new Map();   // the block, its fields, and what an event's form fills in (list-as-file.js plainPart)
  for (const e of root.querySelectorAll('[data-cms], .kiln-ev-when, .kiln-ev-link, time')) {
    if (!e.hasAttribute('data-cms')) {
      const as = plainOf(e);
      if (!as || e.parentElement.closest('[data-cms]') || [...plain.keys()].some((p) => p.contains(e))) continue;
      plain.set(e, as);
    }
    els.push(e);
  }
  const parts = els.map((e, k) => {
    const key = e.getAttribute('data-cms') ?? plain.get(e) ?? null;
    const attrs = {};
    for (const a of e.attributes) if (partAttr(key, a.name)) attrs[a.name] = a.value;
    let own = null;
    if (key != null || !k) {   // of the block itself what stands round its fields: with every word changed, its price or its picture still tells which one it is
      // the fields it holds are parts of their own
      const copy = e.cloneNode(true);
      for (const inner of copy.querySelectorAll('[data-cms]')) {
        inner.innerHTML = '';
        for (const a of [...inner.attributes]) if (a.name !== 'data-cms') inner.removeAttribute(a.name);
      }
      // A day is told by its date: many a site's own script writes "3 days ago" in its place while the page is read.
      own = /^~(when|time)$/.test(plain.get(e) || '') ? [copy, ...copy.querySelectorAll('time')].map((t) => t.getAttribute('datetime') || '').join(' ').trim() || copy.innerHTML : key == null ? copy.outerHTML : copy.innerHTML;   // a day in words only ("Every Monday") is told by them
    }
    const holder = k ? e.parentElement.closest('[data-cms]') : null;
    return { key, html: key != null ? e.innerHTML : null, own, attrs, inside: holder ? els.indexOf(holder) : -1 };
  });
  return { html: box.innerHTML, lost: before !== box.innerHTML, parts };
}

/** The blocks in a piece of a list's HTML, each read as above: what list-as-file.js calls `read`. */
function readList(tag, html) {
  const box = document.createElement(tag);
  box.innerHTML = String(html ?? '');
  cleanBlocks(box);
  return [...box.children].map(readBlock).filter(Boolean);
}

/** Is this the name of a list of blocks on this page? */
function isListKey(key) {
  try { return !!document.querySelector('[data-cms-repeat="' + CSS.escape(key) + '"]'); } catch { return false; }
}

/** Every edit waiting that holds HTML, with what the part was before it: what editsForFile needs to write a list. */
function listsWaiting() {
  const lists = new Map();
  for (const [key, v] of state.pending) if (v.html !== undefined) lists.set(key, { entry: JSON.parse(JSON.stringify(v)), base: state.undoBase.get(key) });
  return lists;
}

/**
 * The edits as they go into this text of the page's file. A list is written
 * from the file's own text, with only what the person changed put into it
 * (list-as-file.js): a drawing, an embed or an attribute the editor's cleaner
 * does not know stays exactly as the file has it. A list brought back whole
 * from a draft or an earlier version is the text of a file already, and goes
 * in as it is. Throws ListLoss when a list cannot be written without losing
 * something, which is before anything is sent.
 */
function editsForFile(text, edits, lists) {
  const { fields } = indexHtml(text);
  return edits.map((e) => {
    const l = e.html !== undefined ? lists.get(e.key) : null;
    const f = l ? fields.get(e.key) : null;
    if (!f || f.kind !== 'repeat' || !f.inner || l.entry.whole) return e;
    const from = typeof l.entry.from === 'string';
    const res = listAsFile({
      tag: f.tag, text: from ? l.entry.from : text.slice(f.inner.start, f.inner.end), now: e.html,
      base: from ? null : l.base, lost: l.entry.lost || [], read: (html) => readList(f.tag, html),
    });
    if (!res.ok) throw new ListLoss(e.key);
    return { ...e, html: res.html };
  });
}

function stageContainer(container, key) {
  const clone = containerCleanHtml(container);
  const before = [...clone.children].map(c => c.outerHTML);
  const html = stagedListHtml(clone);

  // Guard: if sanitizing still dropped the block's element structure (an
  // allowlist gap — e.g. a tag we didn't anticipate), REFUSE to stage rather
  // than publish flattened text that would permanently destroy the block.
  if (html === null) {
    console.error('[kiln] refusing to stage: sanitizing flattened block structure', { key, html });
    setStatus('This block uses markup Kiln couldn’t safely keep, so the edit was not kept. Please report this.', 'error');
    return;
  }

  // The blocks cleaning took something out of. Such a block is written from
  // the file's own text, or the publish is refused: never without what it lost.
  const after = [...clone.children].map(c => c.outerHTML);
  const lost = before.length === after.length ? before.flatMap((b, i) => (b === after[i] ? [] : [i])) : after.map((_, i) => i);
  container.classList.add('kiln-modified');
  stagePending(key, { html, lost });
}

/**
 * A part as it is opened: on the page, where the site's scripts may have written a look anew; as the file has it; and
 * as it was before what is staged for it. A look that stands in one of the three is not the browser's (withoutLooks).
 */
function opening(el, key = null) {
  const was = [el.innerHTML, key && activeOriginalHtml, key && state.undoBase.get(key)].filter(h => typeof h === 'string');
  return { loose: holdsLoose(el), was: was.join('\n'), ...newWatch(el), steps: newSteps() };
}

function startEditing(el, key) {
  // COMMIT the previous field, don't cancel it. Clicking from one field straight
  // into another never reaches the document-level click-away commit (the new
  // field's handler stops propagation), so cancelling here silently REVERTED the
  // first field's edit. Click-away semantics are "save"; Esc is the revert.
  if (state.active && state.active !== el) commitEdit(state.active, state.active.getAttribute('data-cms'));
  // Same rule for an in-progress source-field edit (its own click-away never
  // fires either — this handler stopped propagation).
  if (sourceActive) commitSourceEdit({ away: true });
  // What Undo goes back to is the part as it is now, when the person begins
  // (not as it was when the editor started, mid-animation), and from here on
  // a change to an element inside it is the person's, not a script's.
  beginKey(key, el);
  beginInside(el);
  rememberInside(el);
  state.active = el;
  // THIS element's own pre-edit content, for a correct Esc/cancel. A name
  // repeats across the blocks of a list, so a map keyed by it would paste a
  // sibling block's text into this one.
  activeOriginalHtml = baseHtml(el);
  // Keep this row's floating controls out of the way while typing in it.
  el.closest('.kiln-repeat-item')?.classList.add('kiln-row-editing');
  el.classList.add('kiln-editing');
  el.contentEditable = 'true';
  if (isReachable(el)) typing(el, readableName(key), !el.hasAttribute('data-cms-plain'));
  // Enter makes a paragraph in every browser (Chrome and Firefox would make a <div>, which is not kept)
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* an older browser: tidyTyped reads a <div> as a paragraph */ }
  el.focus();
  openedWith = opening(el, key);
  window.getSelection().collapse(...endOf(el));
  renderToolbar(el, key);
}

function cancelEditing() {
  const el = state.active;
  if (!el) return;
  const key = el.getAttribute('data-cms');
  el.contentEditable = 'false';
  el.classList.remove('kiln-editing');
  el.closest('.kiln-repeat-item')?.classList.remove('kiln-row-editing');
  // Restore THIS element's own content: its pending value if it isn't inside a
  // repeat (repeat fields stage under the container, never their own key), else
  // its captured pre-edit HTML — never the shared-key map, which holds a
  // sibling block's text.
  const inRepeat = !!el.closest('[data-cms-repeat]');
  const pendingEdit = inRepeat ? null : state.pending.get(key);
  const back = pendingEdit?.html ?? activeOriginalHtml;
  // Not innerHTML: the elements that are there stay, with what the site's
  // scripts did to them, and one typed away comes back as itself (keep-inside.js).
  if (back != null) writeInside(el, back);
  state.active = null;
  activeOriginalHtml = null;
  removeToolbar();
  refreshPublishButton();   // what was being typed is no longer counted (typing-counts.js)
  savePendingToStorage();   // what was being typed is no longer kept either
  // Esc leaves the box and the keyboard stays on it (keyboard.js)
  if (isReachable(el) && el.isConnected) { atRest(el, key); el.focus({ preventScroll: true }); }
}

function stagePending(key, patch, opts = {}) {
  const prev = state.pending.get(key);
  // Undo step: exact pending-map state before/after, plus the DOM values to
  // show for each direction (before = last staged value, else the baseline).
  let step = null;
  if (!opts.noUndo) {
    step = { key, prevEntry: prev ? JSON.parse(JSON.stringify(prev)) : undefined };
    if (patch.html !== undefined) {
      step.beforeHtml = prev?.html !== undefined ? prev.html : state.undoBase.get(key);
      step.afterHtml = patch.html;
    }
    if (patch.attrs) {
      const base = state.undoBaseAttrs.get(key) || {};
      step.attrsBefore = {}; step.attrsAfter = {};
      for (const [a, v] of Object.entries(patch.attrs)) {
        step.attrsBefore[a] = prev?.attrs?.[a] !== undefined ? prev.attrs[a] : base[a];
        step.attrsAfter[a] = v;
      }
    }
  }
  const cur = prev || {};
  if (patch.html !== undefined) {
    // A list brought back whole from a draft or an earlier version is the text
    // of a file, and is written as it is. Changed on the page after that, it
    // is written from that text, with the change put into it (editsForFile).
    if (patch.whole) { cur.whole = true; delete cur.from; delete cur.lost; }
    else if (patch.lost) {
      if (cur.whole) { cur.from = cur.html; delete cur.whole; }
      if (patch.lost.length) cur.lost = patch.lost; else delete cur.lost;
    }
    cur.html = patch.html;
  }
  if (patch.attrs) cur.attrs = { ...(cur.attrs || {}), ...patch.attrs };
  state.pending.set(key, cur);
  if (step) {
    step.nextEntry = JSON.parse(JSON.stringify(cur));
    if (undoBucket) undoBucket.steps.push(step);
    else pushUndoEntry({ steps: [step] });
  }
  refreshPublishButton();
}

let cameBack = null;   // the block the last write of a list put on the page (applyKeyDom), if there was one

/** Set a field/container's live DOM to `html` and re-wire editing handles. */
/**
 * A part brought back from a draft or an earlier version was written by
 * whoever saved it, possibly another person, and it goes into the live page
 * as markup. Nothing in it may run in this browser: when DOMPurify's default
 * profile (which keeps a site's own structure, icons and data attributes)
 * would take anything out of it (a script, an event handler, a javascript:
 * link, a frame), the part is not brought back at all. A few attributes the
 * default takes out although they cannot run anything, `target` on a link
 * first among them, are let through for this check (RESTORE_CHECK): without
 * that, a list with one link that opens in a new tab never came back.
 */
function safeToRestore(html, el = null, file = null) {
  if (html === undefined || html === null) return true;
  // Read as the page would read it, in a document that runs nothing: a table row means nothing outside a table, and
  // words in a drawing are read by other rules. It is cleaned in place, so a tag a browser would file under the
  // page's head counts too.
  const doc = document.implementation.createHTMLDocument('');
  const drawing = el && el.namespaceURI !== doc.body.namespaceURI;
  const row = (/^\s*<(tr|td|th|tbody|thead|tfoot)\b/i.exec(String(html)) || [])[1];   // without the element (words kept for another page), the text says it
  const kind = !el ? { tr: 'tbody', td: 'tr', th: 'tr', tbody: 'table', thead: 'table', tfoot: 'table' }[row && row.toLowerCase()]
    : /^(table|thead|tbody|tfoot|tr|select)$/.test(el.localName) && el.localName;
  const box = drawing ? doc.createElementNS(el.namespaceURI, el.localName) : doc.createElement(kind || 'div');
  const root = doc.createElement('div');
  if (drawing) root.append(doc.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  box.innerHTML = String(html);
  (drawing ? root.firstChild : root).append(box);
  // What the page's own file has in this part is the site's, not something that came with the kept words.
  const filed = typeof file === 'string' ? file : el && !drawing && el.isConnected ? inFile(el) : null;
  if (filed !== null) standIn(box, filed, undefined, undefined, true);
  try { DOMPurify.sanitize(root, { ...RESTORE_CHECK, IN_PLACE: true }); } catch { return false; }
  // An HTML comment is taken out too, and cannot run: it does not count.
  return DOMPurify.removed.every(r => r.element && r.element.nodeType === Node.COMMENT_NODE);
}

let notPutBack = 0;   // parts the last Undo or Redo was asked to show and did not (applyKeyDom), so it can say so
const NOT_PUT_BACK = 'That could not be put back on the page, because the part holds code that Kiln does not put back by itself. Reload the page to see it as it is saved.';

function applyKeyDom(key, html) {
  if (html === undefined) return null;
  const esc = CSS.escape(key);
  const rep = document.querySelector(`[data-cms-repeat="${esc}"]`);
  if (!safeToRestore(html, rep || document.querySelector(`[data-cms="${esc}"]`))) { notPutBack++; return null; }
  cameBack = null;
  if (rep) {
    const had = new Set(rep.children);
    // Not innerHTML: the blocks that are already there stay the elements they
    // are, with what the site's own scripts did to them (keep-blocks.js).
    writeBlocks(rep, html, tidyBlocks);
    setupRepeat(rep, key);
    rep.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
    // The block that is on the page now and was not: the one to show the person.
    cameBack = [...rep.children].find(c => !had.has(c) && c.classList.contains('kiln-repeat-item')) || null;
    return rep;
  }
  const el = document.querySelector(`[data-cms="${esc}"]`);
  // The same for a field: its elements stay the ones the site's scripts know (keep-inside.js).
  if (el) writeInside(el, html);
  return el;
}

/** Uploads an Undo took off the list of what is sent, for the Redo that needs them again. */
const putAside = new Map();   // repo path -> base64

/**
 * A picture that waits for Publish has an address that leads nowhere yet. When
 * Undo or Redo puts such an address back, the file is on the list again and
 * the picture is shown from it.
 */
function showWaiting(key) {
  if (cfg.sandbox) return;
  const root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '', at = (url) => root + String(url).replace(/^\//, '');
  const back = (url) => { const p = at(url); if (url && putAside.has(p)) { stageBinary(p, putAside.get(p)); putAside.delete(p); } return state.pendingBinaries.get(p); };
  for (const part of document.querySelectorAll(`[data-cms="${CSS.escape(key)}"],[data-cms-repeat="${CSS.escape(key)}"]`)) {
    for (const img of [part, ...part.querySelectorAll('img')]) {
      const src = img.tagName === 'IMG' ? img.getAttribute('src') : null;
      if (!src?.startsWith('/')) continue;
      back(img.getAttribute('data-kiln-master'));
      const file = back(src);
      if (!file) continue;
      img.setAttribute('data-kiln-src', src);
      oneFile(img);
      img.src = `data:image/${/\.jpe?g$/i.test(src) ? 'jpeg' : /\.png$/i.test(src) ? 'png' : 'webp'};base64,${file}`;
    }
  }
}

function applyUndoStep(s, dir) {
  if (s.restoring) {   // a whole-page restore that was kept: Undo takes the waiting restore away again
    state.restoring = dir === 'before' ? (s.restoringBefore || null) : s.restoring;
    return null;
  }
  if (s.srcRef) {   // a source-mode field edit (only exists once source fields staged)
    const entry = dir === 'before' ? s.prevEntry : s.nextEntry;
    swapUpload(state.pendingSource.get(s.srcRef), entry);
    if (entry === undefined) state.pendingSource.delete(s.srcRef);
    else state.pendingSource.set(s.srcRef, { ...entry });
    syncSourceDom(s.srcRef);
    return sourceFieldEls(state.sourceFields?.get(s.srcRef))[0] || null;
  }
  if (s.formSwap) {   // a Kiln form changed in its panel: the form shown and the staged change go back and forth together
    const { was, now, op, prev } = s.formSwap;
    const [from, to] = dir === 'before' ? [now, was] : [was, now];
    if (from.isConnected) from.replaceWith(to);
    const ops = state.pendingStructural, [out, back] = dir === 'before' ? [op, prev] : [prev, op];
    if (out && ops.includes(out)) ops.splice(ops.indexOf(out), 1);
    if (back && !ops.includes(back)) ops.push(back);
    return to.isConnected ? to : null;
  }
  if (s.formAgain) {   // a form made in this visit and changed again before Publish: the form shown and what is staged for it go back and forth together
    const { was, now, op, before, after } = s.formAgain;
    const [from, to] = dir === 'before' ? [now, was] : [was, now];
    if (from.isConnected) from.replaceWith(to);
    Object.assign(op, dir === 'before' ? before : after);
    if (swapped.has(op)) swapped.get(op).now = to;
    return to.isConnected ? to : null;
  }
  if (s.formGone) {   // a Kiln form removed in its panel: the form shown, its removal and the change that waited before it go back and forth together
    const { node, place, op, prev } = s.formGone;
    const ops = state.pendingStructural, [out, back] = dir === 'before' ? [op, prev] : [prev, op];
    if (dir === 'before') place(); else node.remove();
    if (out && ops.includes(out)) ops.splice(ops.indexOf(out), 1);
    if (back && !ops.includes(back)) ops.push(back);
    return node.isConnected ? node : null;
  }
  if (s.frame) return s.frame.run(dir);   // a video or a map at another address, or taken away (video-map.js)
  if (s.structural) {   // a section that was added (gallery/events/blocks) — or removed
    // For an ADD, "before" = section gone; for a REMOVAL it's the mirror image.
    // `unstaged` = a pending insert withdrawn via ✕: node AND its insert op
    // travel together (both present "before", both gone "after").
    const wantPresent = (s.structural.removed || s.structural.unstaged) ? dir === 'before' : dir === 'after';
    if (wantPresent) {
      if (s.structural.place) s.structural.place();
      else (document.querySelector('main') || document.body).appendChild(s.structural.node);
    } else {
      s.structural.node.remove();
    }
    const opWanted = s.structural.removed ? !wantPresent : wantPresent;
    const i = s.structural.op ? state.pendingStructural.indexOf(s.structural.op)
      : state.pendingStructural.findIndex(op => op.html === s.structural.html);
    if (opWanted) { if (!cfg.sandbox && s.structural.op && i === -1) state.pendingStructural.push(s.structural.op); }
    else if (i !== -1) state.pendingStructural.splice(i, 1);
    return s.structural.node;
  }
  const entry = dir === 'before' ? s.prevEntry : s.nextEntry;
  if (entry === undefined) state.pending.delete(s.key);
  else state.pending.set(s.key, JSON.parse(JSON.stringify(entry)));
  const el = applyKeyDom(s.key, dir === 'before' ? s.beforeHtml : s.afterHtml);
  const attrs = dir === 'before' ? s.attrsBefore : s.attrsAfter;
  if (attrs) {
    document.querySelectorAll(`[data-cms="${CSS.escape(s.key)}"]`).forEach(n => {
      for (const [a, v] of Object.entries(attrs)) {
        // Undefined "before" for an image-swap attr means it didn't exist —
        // REMOVE it (don't skip), so an undone swap can't leave data-kiln-src
        // behind to be re-committed later. Also retire the orphaned upload.
        if (v === undefined) {
          // (the same for the full-size original a new picture brought with it: dropping the change frees what it held)
          if (a === 'data-kiln-src' || a === 'data-kiln-master') {
            const orphan = n.getAttribute(a);
            if (orphan) for (const p of [...state.pendingBinaries.keys()]) if (p.endsWith(orphan.replace(/^\//, ''))) { putAside.set(p, state.pendingBinaries.get(p)); state.pendingBinaries.delete(p); }
            if (orphan) masterBitmaps.delete(orphan);
            n.removeAttribute(a);
          }
        } else if (a === 'style') showStyle(n, v);   // a size put back, with what the site's scripts put on the picture left on it
        else {
          // The demo: another picture is going in this place, and the original held in memory for the one leaving goes with it.
          const held = a === 'src' ? n.getAttribute('data-kiln-master') || '' : '';
          if (held.startsWith('/kiln-demo-master-')) { masterBitmaps.delete(held); n.removeAttribute('data-kiln-master'); }
          // Which file it is waiting with goes with the address: another address, another file (showWaiting puts it back).
          if (a === 'src') n.removeAttribute('data-kiln-src');
          n.setAttribute(a, v);
        }
      }
    });
  }
  showWaiting(s.key);
  const modified = state.pending.has(s.key);
  const esc = CSS.escape(s.key);
  document.querySelectorAll(`[data-cms="${esc}"],[data-cms-repeat="${esc}"]`)
    .forEach(n => n.classList.toggle('kiln-modified', modified));
  return el || document.querySelector(`[data-cms="${esc}"],[data-cms-repeat="${esc}"]`);
}

/**
 * Show the person the part that changed: flash it, and move the page only as
 * far as it takes to see it (in-view.js). On a phone the editor's own buttons
 * lie along the bottom and its line of words along the top.
 */
function showChanged(el, ms = 1200) {
  const r = el.getBoundingClientRect();
  const how = whereTo({ top: r.top, bottom: r.bottom }, window.innerHeight, isMobileEditor() ? { top: 56, bottom: 90 } : {});
  if (how !== 'stay') el.scrollIntoView({ behavior: 'smooth', block: how });
  el.classList.add('kiln-flash');
  setTimeout(() => el.classList.remove('kiln-flash'), ms);
}

function undoEdit() {
  // Mid-edit? Commit the field first so the in-progress change becomes the top
  // undo entry — then this undo takes the field back to how it was.
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const entry = editHistory.undo.pop();
  if (!entry) { setStatus('Nothing to undo', 'idle'); return; }
  let el = null, block = null;
  notPutBack = 0;
  for (const s of [...entry.steps].reverse()) { el = applyUndoStep(s, 'before') || el; block = cameBack || block; }
  editHistory.redo.push(entry);
  refreshPublishButton(); updateUndoUi();
  // A block that came back is shown where it is; the page does not go to the middle of its list.
  if (block || el) showChanged(block || el);
  // Never "Undone" when the page still shows the change: the part held something the editor does not put back by itself.
  if (notPutBack) setStatus(NOT_PUT_BACK, 'error');
  else setStatus('Undone', 'saved');
}

function redoEdit() {
  const entry = editHistory.redo.pop();
  if (!entry) { setStatus('Nothing to redo', 'idle'); return; }
  let el = null, block = null;
  notPutBack = 0;
  for (const s of entry.steps) { el = applyUndoStep(s, 'after') || el; block = cameBack || block; }
  editHistory.undo.push(entry);
  refreshPublishButton(); updateUndoUi();
  if (block || el) showChanged(block || el);
  if (notPutBack) setStatus(NOT_PUT_BACK, 'error');
  else setStatus('Redone', 'saved');
}

function updateUndoUi() {
  const wrap = document.getElementById('kiln-undo-wrap');
  if (!wrap) return;
  const canUndo = editHistory.undo.length > 0, canRedo = editHistory.redo.length > 0;
  wrap.hidden = !canUndo && !canRedo;
  const u = wrap.querySelector('#kiln-undo-btn'), r = wrap.querySelector('#kiln-redo-btn');
  if (u) u.disabled = !canUndo;
  if (r) r.disabled = !canRedo;
  placeQuickRow();
}

// ⌘Z / ⌘⇧Z (Ctrl+Z / Ctrl+Y on Windows). While TYPING in a field or input the
// browser's native undo applies; this only fires between edits.
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k !== 'z' && !(k === 'y' && e.ctrlKey)) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.getElementById('kiln-modal')) return;   // a dialog is open — leave keys alone
  e.preventDefault();
  if (k === 'y' || e.shiftKey) redoEdit(); else undoEdit();
});

// Text pasted into a part that is one paragraph, heading or line comes in as
// words, with the formatting the toolbar itself offers and nothing else: no
// heading, no paragraph of its own, no table, no picture, no class and no
// style from the page it was copied from (one-paragraph.js). A richer part
// takes headings, paragraphs, lists and pictures too, without the look they had
// (paste-rich.js). Words with no formatting are the browser's own to paste.
document.addEventListener('paste', (e) => {
  const rich = e.clipboardData && richPartAt(e.target);
  if (rich) { pasteRich(e, rich); return; }
  const el = state.active;
  if (!el || !el.isContentEditable || !e.clipboardData || !(e.target instanceof Node) || !el.contains(e.target)) return;
  if (el.hasAttribute('data-cms-plain') || holdsBlocks(el.tagName)) return;
  e.preventDefault();
  const pasted = e.clipboardData.getData('text/html');
  const put = pasted
    ? inlineHtml(new DOMParser().parseFromString(pasted, 'text/html').body, { strict: true })
    : escapeHtml(e.clipboardData.getData('text/plain')).trim().replace(/\r?\n/g, '<br>');
  if (put) document.execCommand('insertHTML', false, DOMPurify.sanitize(put, SANITIZE));
}, true);

// What was last copied out of a part here, as the part has it: pasted back, it
// is that again, with the site's own styles and a picture not yet published.
let copiedHere = null;   // { text, html, ground }
/** The background that words at `node` stand on: { color, image }. */
function groundUnder(node) {
  for (let e = node?.nodeType === 1 ? node : node?.parentElement; e; e = e.parentElement) {
    const { backgroundColor: color, backgroundImage: image } = getComputedStyle(e);
    if (image !== 'none' || !isClear(color)) return { color, image };
  }
  return { color: 'rgb(255, 255, 255)', image: 'none' };
}
for (const type of ['copy', 'cut']) document.addEventListener(type, (e) => {
  const sel = window.getSelection();
  copiedHere = null;
  if (!partTypedIn(e.target) || !sel.rangeCount || sel.isCollapsed) return;   // also out of a heading: a word of it is a word, and not a heading where it is pasted
  const range = sel.getRangeAt(0), box = document.createElement('div');
  box.appendChild(range.cloneContents());
  // With what the words stand in: the bold or the link around them, the list around its items
  for (let n = range.commonAncestorContainer; n && !n.matches?.('[data-cms], .kiln-editing'); n = n.parentNode) {
    if (n.nodeType !== 1) continue;
    const list = /^(UL|OL)$/.test(n.tagName);
    if (isBlockTag(n.tagName) && !list) break;
    const around = n.cloneNode(false);
    around.append(...box.childNodes);
    box.append(around);
    if (list) break;
  }
  copiedHere = { text: sel.toString(), html: box.innerHTML, ground: groundUnder(range.commonAncestorContainer) };
}, true);

function pasteRich(e, el) {
  const pasted = e.clipboardData.getData('text/html');
  if (!pasted) return;
  const words = e.clipboardData.getData('text/plain'), same = (t) => String(t).replace(/\s+/g, ' ').trim();
  const md = state.active !== el;
  // A formatted text from a content file: what is kept as the file has it is not pasted over (guardKept says so)
  if (md) { const r = window.getSelection().getRangeAt(0); if (!r.collapsed && [...el.querySelectorAll(`[${KEEP_ATTR}^="b"]`)].some(k => r.intersectsNode(k))) return; }
  e.preventDefault();
  const levels = [...document.querySelectorAll('h2, h3, h4, h5, h6')].filter(h => !h.closest('[id^="kiln-"]')).map(h => Number(h.tagName[1]));
  let put = copiedHere && same(copiedHere.text) && same(copiedHere.text) === same(words) ? copiedHere.html
    : richHtml(new DOMParser().parseFromString(pasted, 'text/html').body, { heading: headingsOf(levels), classes: !md && Array.isArray(cfg.styles) ? cfg.styles.map(s => s.class) : [], underline: !md })
      || escapeHtml(words).trim().replace(/\r?\n/g, '<br>');
  if (!put) return;
  if (copiedHere && put === copiedHere.html && typeof openedWith.was === 'string') {   // from another part of this page: its colors come along, where they can be read
    put = readableOn(put, copiedHere.ground, groundUnder(window.getSelection().anchorNode));
    openedWith.was += `\n${put}`;
  }
  const sel = window.getSelection(), line = sel.anchorNode?.nodeType === 1 && sel.anchorNode !== el && !sel.anchorNode.textContent ? sel.anchorNode : null;
  document.execCommand('insertHTML', false, DOMPurify.sanitize(put, SANITIZE));
  // Firefox leaves the empty line that was pasted into below what came in. One Undo takes both back.
  if (line?.isConnected && el.contains(line) && !line.textContent && !line.querySelector('img') && !line.contains(sel.anchorNode)) {
    openedWith.steps.during.add(el.innerHTML);
    document.execCommand('forwardDelete');
    openedWith.steps.during.delete(el.innerHTML);
  }
}

/** What the list buttons work with (list-button.js): the selection, the browser's own command, and what Undo is to do about them. */
const browserList = () => ({ sel: window.getSelection(), exec: (cmd, value = null) => document.execCommand(cmd, false, value), again: (cmd, still) => setTimeout(() => { if (still()) document.execCommand(cmd); }, 0), steps: openedWith.steps });
/** The rich part being typed in that `node` is in, or null. */
function richPartAt(node) {
  const el = state.active || (sourceActive?.rich ? sourceActive.el : null);
  return el && el.isContentEditable && holdsBlocks(el.tagName) && !el.hasAttribute('data-cms-plain') && node instanceof Node && el.contains(node) ? el : null;
}
/** The part being typed in that `node` is in, of one line or of several, or null. */
function partTypedIn(node) {
  const el = state.active || (sourceActive?.rich ? sourceActive.el : null);
  return el && el.isContentEditable && node instanceof Node && el.contains(node) ? el : null;
}
document.addEventListener('beforeinput', (e) => {
  if (partTypedIn(e.target)) noteBefore(openedWith, e.inputType, window.getSelection().rangeCount ? window.getSelection().getRangeAt(0) : null);
  const el = e.inputType === 'deleteContentBackward' ? richPartAt(e.target) : null;
  const cmd = el && backspaceInList(el, window.getSelection());
  if (!cmd) return;
  e.preventDefault();
  pressList(el, cmd, browserList());
}, true);
document.addEventListener('input', (e) => {
  const typed = partTypedIn(e.target);
  if (typed) noteInput(openedWith, typed, e.inputType);
  const el = richPartAt(e.target);
  if (!el) return;
  if (/^history/.test(e.inputType || '')) afterUndo(el, e.inputType, browserList());
  showAsKept(el);
}, true);

/**
 * The inside of `box`, a copy of the part `el`, as that part can hold it: in
 * one paragraph, heading or line the blocks each Enter makes are line breaks
 * (one-paragraph.js), and in a rich part a list or a paragraph the browser put
 * inside another paragraph is out of it (list-button.js).
 */
function asHeld(box, el) {
  if (holdsBlocks(el.tagName)) {
    const back = standIn(box, inFile(el), isBox);   // a box of the page's own is no line somebody typed
    const held = tidyTyped(box, state.active === el ? openedWith : {});
    return (back ? back(held) : held).innerHTML;
  }
  if (state.active === el && openedWith.was !== null) withoutLooks(box, openedWith.was, openedWith.pressed);
  return holdsBlockMarkup(box) ? inlineHtml(box) : box.innerHTML;
}
/** A copy of a part; while it is typed in, with a mark on what was typed or pressed, which asHeld takes off again (typed-looks.js). */
const copyTyped = (el) => (el.hasAttribute('data-cms-plain') || openedWith.was === null || (el !== state.active && el !== sourceActive?.el) ? el.cloneNode(true) : copyOf(el, openedWith));
/** The part's inside now, or `html` in its place, as the part can hold it; the editor's own controls aside. */
function heldHtml(el, html = null) {
  const box = html === null ? copyTyped(el) : el.cloneNode(false);
  if (html !== null) box.innerHTML = html;
  box.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add, #kiln-toolbar').forEach(n => n.remove());
  return el.hasAttribute('data-cms-plain') ? box.innerHTML : asHeld(box, el);
}

/** A part's inside as the page's file has it, for telling what is the site's own (own-parts.js); null where the file does not say. */
function inFile(el) {
  const key = el.getAttribute('data-cms');
  // A repeated block's parts share their names, so there the part is asked what it held when it was opened.
  if (el.closest('[data-cms-repeat]')) return state.active === el && typeof activeOriginalHtml === 'string' ? activeOriginalHtml : null;
  const had = key ? attrsInFile(key, [undefined])[0] : null;
  return typeof had === 'string' ? had : key && state.undoBase.get(key) !== undefined ? state.undoBase.get(key) : null;
}
/** Words of a rich part cleaned, with what the site itself has in it put back (own-parts.js). */
function cleaned(html, el) {
  const own = el ? inFile(el) : null;
  if (!own) return DOMPurify.sanitize(html, SANITIZE);
  const box = document.implementation.createHTMLDocument('').createElement(el.localName);
  box.innerHTML = html;
  const back = standIn(box, own);
  if (!back) return DOMPurify.sanitize(html, SANITIZE);
  return back(DOMPurify.sanitize(box.innerHTML, { ...SANITIZE, RETURN_DOM: true })).innerHTML;
}

/** The committed value of a field's HTML (sanitized rich text, or escaped plain text). */
function fieldValue(html, plain, el = null) {
  // Editing chrome can sit inside a field's DOM (row controls, the toolbar).
  // Remove it as ELEMENTS first — sanitizing alone strips the tags but keeps
  // their text, which is how ↑↓＋🏷✕ once ended up inside a table cell's value.
  const d = document.createElement('div');
  d.innerHTML = html;
  d.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add, #kiln-toolbar').forEach(n => n.remove());
  if (plain) return escapeHtml(d.textContent);
  return cleaned(d.innerHTML, el);
}

function commitEdit(el, key) {
  const plain = el.hasAttribute('data-cms-plain');
  // What the file would now say of each element inside: the file's own class
  // and style plus what the person changed, never what a script put there.
  settleInside(el);
  let html = committedHtml(el, plain);
  // A heading or paragraph that was one link around all of its words is that
  // link still when the words were typed over (keep-link.js). The link is the
  // file's own, and it goes through the sanitizer like everything else.
  const linked = plain || state.active !== el ? html : keepLink(activeOriginalHtml, html);
  const linkKept = linked !== html;
  if (linkKept) html = cleaned(linked, el);
  // The page shows what will be published: what the sanitizer does not keep goes now.
  // So does a block put inside one paragraph or heading (each Enter makes one): it is shown as what it is kept as.
  if (linkKept || fieldValue(el.innerHTML, plain, el) !== el.innerHTML || (!plain && heldHtml(el) !== el.innerHTML)) writeInside(el, html);
  el.contentEditable = 'false';
  el.classList.remove('kiln-editing');
  el.closest('.kiln-repeat-item')?.classList.remove('kiln-row-editing');

  // Link elements: apply the toolbar's href before staging (scheme-sanitized).
  // Exclude the image toolbar's alt-text input, which shares the styling class
  // but is NOT an href — otherwise editing a link while an image toolbar is
  // open would write the alt text into the link's href.
  const hrefInput = el.tagName === 'A' ? document.querySelector('#kiln-toolbar .kiln-href-input:not([data-act="alt"])') : null;
  const hrefValue = hrefInput ? safeUrl(fullAddress(hrefInput.value)) : null;
  const hrefChanged = hrefInput && hrefValue !== el.getAttribute('href');

  const repeat = el.closest('[data-cms-repeat]');

  // Clicking into a field and back out WITHOUT changing anything must not create
  // a phantom edit (which would light up the badge and enable Publish/Discard).
  // Crucially, if an edit was staged earlier this session and the field is now
  // back to its original value, we must DROP the staged edit — otherwise Publish
  // commits that stale intermediate value while the page shows the original.
  // (Repeat fields share keys and stage as a whole container, so they never take
  // this path; they always re-stage from the current DOM below.)
  // Unchanged is "reads as its baseline does", both as the file would hold them:
  // an animation that moved on while the field was open is not a change.
  const base = state.undoBase.get(key);
  const unchanged = !repeat && base !== undefined && fieldValue(heldHtml(el, base), plain, el) === html && !hrefChanged;
  if (unchanged) {
    if (state.pending.has(key)) {
      const prev = state.pending.get(key);
      // Only the words are as they were. What waits for the element itself (a link's new address) goes on waiting.
      const { html: words, ...rest } = JSON.parse(JSON.stringify(prev));
      const more = rest.attrs && Object.keys(rest.attrs).length ? rest : undefined;
      if (more) state.pending.set(key, more);
      else { state.pending.delete(key); el.classList.remove('kiln-modified'); }
      // Record the un-stage as a normal undo step so ⌘Z still restores it.
      if (!more || words !== undefined) {
        pushUndoEntry({ steps: [{ key, prevEntry: JSON.parse(JSON.stringify(prev)), nextEntry: more && JSON.parse(JSON.stringify(more)),
          beforeHtml: words, afterHtml: base }] });
      }
    }
    state.active = null;
    // Drawn again whether or not a staged edit went: the count may hold words that were
    // typed here and put back before the short moment had passed (typing-counts.js).
    refreshPublishButton();
    removeToolbar();
    atRest(el, key);
    return;
  }

  el.classList.add('kiln-modified');
  if (hrefChanged) el.setAttribute('href', hrefValue);

  if (repeat) {
    // Fields inside repeatable blocks publish as the whole container,
    // so duplicated blocks (with duplicate keys) stay unambiguous.
    stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
  } else {
    undoGroup(() => {
      stagePending(key, { html });
      if (hrefChanged) stagePending(key, { attrs: { href: hrefValue } });
    });
  }
  state.active = null;
  removeToolbar();
  atRest(el, key);
  if (linkKept) setStatus(LINK_KEPT, 'idle', { hold: 9000 });
}

/**
 * The HTML to commit for a field: its inside as the page's file would hold it
 * (file-state.js), not as the site's scripts have left it on this visit, with
 * blob previews swapped for their real repo paths.
 */
function committedHtml(el, plain = el.hasAttribute('data-cms-plain')) {
  const clone = plain ? el.cloneNode(true) : copyTyped(el);
  insideAsFile(clone, el);
  clone.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add, #kiln-toolbar').forEach(n => n.remove());
  if (plain) return escapeHtml(clone.textContent);
  clone.querySelectorAll('img[data-kiln-src]').forEach(img => {
    img.setAttribute('src', img.getAttribute('data-kiln-src'));
    img.removeAttribute('data-kiln-src');
  });
  return cleaned(asHeld(clone, el), el);
}

/**
 * A field's inside as the file would hold it, whole: what Undo, Esc and Drop
 * put back. Not through the sanitizer, so that markup the file has and the
 * editor would not write itself is not lost from the page by an Undo.
 */
function baseHtml(el) {
  const clone = el.cloneNode(true);
  insideAsFile(clone, el);
  clone.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add, #kiln-toolbar').forEach(n => n.remove());
  stripFocus(clone);
  return clone.innerHTML;
}

// ─── Images ──────────────────────────────────────────────────────────────────

/** Mini toolbar for images: replace, description, done. */
function imageToolbar(img, key) {
  beginKey(key, img);   // what Undo goes back to: the picture showing now, which a lazy loader may have put there since the editor started
  removeToolbar();
  const tb = document.createElement('div');
  tb.id = 'kiln-toolbar';
  tb.innerHTML = `
    ${TB_GRIP}
    <span class="kiln-tb-label" title="${escapeHtml(key)}">${escapeHtml(readableName(key))}</span>
    <button class="kiln-tb-fmt kiln-tb-attach" data-act="replace">Replace image…</button>
    ${canCrop(largestAddress(img)) ? '<button class="kiln-tb-fmt" data-act="crop" title="Choose which part of the picture stays">Crop</button>' : ''}
    <span class="kiln-tb-hint">drag the ● corner to resize</span>
    <input class="kiln-href-input" data-act="alt" type="text" value="${escapeHtml(img.getAttribute('alt') || '')}"
      placeholder="Describe this picture" title="What the picture shows, for people who can’t see it" aria-label="Picture description">
    ${hasFeature('ai') ? '<button class="kiln-tb-fmt" id="kiln-ai" data-act="ai-alt" title="Have AI describe this picture">✨ Describe</button>' : ''}
    <button class="kiln-tb-save" data-act="done">Done</button>`;
  tb.setAttribute('role', 'toolbar');
  tb.setAttribute('aria-label', `Picture tools: ${readableName(key)}`);
  tb._kilnFor = img;
  tb._kilnPicture = true;
  tb._kilnLeave = () => { finish(); removeHandles(); document.removeEventListener('click', away); };
  document.body.appendChild(tb);
  positionToolbar(tb, img);
  makeToolbarDraggable(tb);

  const altInput = tb.querySelector('[data-act="alt"]');
  const finish = () => {
    if (altInput.value !== (img.getAttribute('alt') || '')) {
      img.setAttribute('alt', altInput.value);
      img.classList.add('kiln-modified');
      const repeat = img.closest('[data-cms-repeat]');
      if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
      else stagePending(key, { attrs: { alt: altInput.value } });
    }
    endOn(img);
    tb.remove();
  };
  tb.querySelector('[data-act="replace"]').onclick = (e) => { e.stopPropagation(); replaceImage(img, key); };
  const cropBtn = tb.querySelector('[data-act="crop"]');
  if (cropBtn) cropBtn.onclick = (e) => { e.stopPropagation(); cropPicture(img, (file) => addImageWithMaster(img, key, file)); };
  const aiAltBtn = tb.querySelector('[data-act="ai-alt"]');
  if (aiAltBtn) aiAltBtn.onclick = (e) => { e.stopPropagation(); assistAltText(img, key, altInput, aiAltBtn); };

  const handle = enableImageDragResize(img, key);
  // Match ANY current handle, not the one captured above: "Replace image…"
  // spawns a fresh handle (showResizeNow), and treating it as an outside click
  // closed this toolbar after the first drag.
  const removeHandles = () => document.querySelectorAll('.kiln-img-handle').forEach(h => h.remove());
  // Done ends all of it: listening on for "a click elsewhere" put an undone description back at the next click.
  tb.querySelector('[data-act="done"]').onclick = (e) => { e.stopPropagation(); finish(); removeHandles(); document.removeEventListener('click', away); };
  const away = (e) => {
    // the picture chooser is part of this toolbar's work: it stays for the description
    if (!tb.contains(e.target) && e.target !== img && !e.target.closest('.kiln-img-handle, #kiln-modal')) {
      finish(); removeHandles(); document.removeEventListener('click', away);
    }
  };
  setTimeout(() => document.addEventListener('click', away), 0);
}

/**
 * A bottom-right drag handle on an editable image. Dragging live-resizes how the
 * image DISPLAYS; on release the file is resampled to be web-ready at that size,
 * while the largest version we have is retained (data-kiln-master) so you can
 * drag back up later without quality loss.
 */
function enableImageDragResize(img, key, stage = true) {
  document.querySelectorAll('.kiln-img-handle').forEach(h => h.remove());   // one at a time
  const handle = document.createElement('div');
  handle.className = 'kiln-img-handle';
  handle.title = 'Drag to resize. The file is remade at the new size.';
  document.body.appendChild(handle);
  const place = () => {
    const r = img.getBoundingClientRect();
    // Centred on the image's corner, but never past the edge of the page: on a
    // full-width image it would hang outside and make the whole page scroll sideways.
    const size = handle.offsetWidth || 22;
    const left = Math.min(r.right - size / 2, document.documentElement.clientWidth - size - 2);
    handle.style.left = `${left + window.scrollX}px`;
    handle.style.top = `${r.bottom + window.scrollY - size / 2}px`;
  };
  place();
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  handle.remove = ((orig) => function () {
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
    orig.call(handle);
  })(handle.remove);

  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    drag = { startX: e.clientX, startW: img.getBoundingClientRect().width };
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('kiln-img-handle-on');
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const w = Math.max(40, Math.round(drag.startW + (e.clientX - drag.startX)));
    const maxW = (img.parentElement?.getBoundingClientRect().width) || window.innerWidth;
    img.style.width = `${Math.min(w, Math.round(maxW))}px`;
    img.style.height = 'auto';
    place();
  });
  handle.addEventListener('pointerup', async (e) => {
    if (!drag) return;
    const finalW = img.getBoundingClientRect().width;
    drag = null;
    handle.classList.remove('kiln-img-handle-on');
    await resampleToDisplay(img, key, Math.round(finalW), stage);
    place();
  });
  return handle;
}

/**
 * A picture is about to show a file of its own. Its other sizes (srcset, and the sources of a <picture>) are files of
 * the old one, and a browser takes them before src: the owner and every visitor would go on seeing the old picture.
 */
function oneFile(img) {
  img.removeAttribute('srcset');
  img.removeAttribute('sizes');
  if (img.parentElement?.localName === 'picture') img.parentElement.querySelectorAll(':scope > source').forEach((s) => s.remove());
}

/** A GIF that moves: drawn again it would stand still, so its file is used as it is. */
async function movingGif(file) {
  if (file.type !== 'image/gif' || file.size > 12 * 1048576) return null;
  const b = new Uint8Array(await file.arrayBuffer());
  let frames = 0;
  for (let i = 0; i + 2 < b.length && frames < 2; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 4) frames++;
  if (frames < 2) return null;
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { blob: file, base64: btoa(bin), ext: 'gif', type: 'image/gif' };
}

/** Load any URL (data:, blob:, /path) into an ImageBitmap. */
async function urlToBitmap(url) {
  const res = await fetch(url, { cache: 'no-store' });
  return createImageBitmap(await res.blob());
}

/**
 * Resample the retained master image to ~DPR×cssWidth and set it as the src.
 * `stage` false = the image lives inside a rich-text field being edited, so the
 * field's own commit persists it (no separate keyed staging).
 */
async function resampleToDisplay(img, key, cssWidth, stage = true) {
  try {
    // The master is the largest version we hold. First resize captures it.
    let master = img.getAttribute('data-kiln-master')
      || img.getAttribute('data-kiln-src') || img.getAttribute('src');
    master = safeUrl(master);
    // SVGs are vector — they scale losslessly, so there's nothing to re-sample.
    // Just set the display width and stage it.
    // A GIF would stop moving: it keeps its file too.
    if (/\.(?:svg|gif)(\?|#|$)/i.test(master) || /^data:image\/(?:svg|gif)/i.test(master)) {
      img.style.width = `${cssWidth}px`;
      img.style.height = 'auto';
      img.removeAttribute('data-kiln-master');
      if (stage) stageImageEl(img, key);
      setStatus(`Sized to ${cssWidth}px. Publish to keep it`, 'saved');
      return;
    }
    img.setAttribute('data-kiln-master', master);
    setStatus('Re-sampling to fit…', 'saving');
    // Prefer the in-memory master bitmap (set when the image was added) so a
    // resize BEFORE publish resamples from the original, not a URL that isn't live.
    let bmp = masterBitmaps.get(master);
    if (!bmp) {
      // The master path may not be live yet (upload queued for the next
      // Publish) — fall back to what the image is showing right now.
      try { bmp = await urlToBitmap(master); }
      catch { bmp = await urlToBitmap(img.currentSrc || img.src); }
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.min(Math.round(cssWidth * dpr), bmp.width, 2400));
    const scaled = await bitmapToScaled(bmp, targetW);
    const blob = scaled.blob, base64 = scaled.base64;

    // The awaits above yield to other handlers — if anything replaced this
    // element meanwhile (e.g. a field commit rewrote its innerHTML), finishing
    // would resize a detached node and, worse, retire the LIVE image's queued
    // upload from pendingBinaries (publishing a page that references a file
    // that never gets committed). Bail instead.
    if (!img.isConnected) {
      setStatus('That picture changed while Kiln was resizing it. Click it and resize again.', 'error');
      return;
    }

    if (refusedByDemo(scaled)) return;
    img.style.width = `${cssWidth}px`;
    img.style.height = 'auto';
    oneFile(img);
    if (cfg.sandbox) {
      img.src = `data:${scaled.type};base64,${base64}`;
      if (stage) stageImageEl(img, key);
      setStatus(`Sized to ${cssWidth}px, and the file was remade at that size (${Math.round(blob.size / 1024)} KB). Publish to keep it.`, 'saved');
      return;
    }
    // Repeated drag-resizes supersede each other: drop the previous (uncommitted)
    // intermediate so we don't commit a pile of throwaway sizes on Publish.
    // Never the file the picture names as its original, though. For a picture
    // put inside a paragraph, or made smaller with a size button, the first
    // file queued IS the original: dropping it published data-kiln-master
    // pointing at a file that was never saved.
    const prev = img.getAttribute('data-kiln-src');
    // It is put aside, for the Undo that needs it again, and it stays while another picture on the page shows it (a copy of the block).
    const gone = prev && safeUrl(prev) !== master ? (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + prev.replace(/^\//, '') : null;
    const shownToo = gone && [...document.querySelectorAll('img[data-kiln-src]')].some((i) => i !== img && i.getAttribute('data-kiln-src') === prev);
    if (gone && !shownToo && state.pendingBinaries.has(gone)) { putAside.set(gone, state.pendingBinaries.get(gone)); state.pendingBinaries.delete(gone); }
    const name = `img-${Date.now().toString(36)}.${scaled.ext}`;
    const at = picturesAt(img);
    const repoPath = (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${at}/${name}`;
    stageBinary(repoPath, base64);   // committed with Publish, not now
    img.src = URL.createObjectURL(blob);
    img.setAttribute('data-kiln-src', `/${at}/${name}`);
    if (stage) stageImageEl(img, key);
    setStatus(`Sized to ${cssWidth}px, and the file was remade at that size (${Math.round(blob.size / 1024)} KB). Publish to put it live.`, 'saved');
  } catch (err) {
    console.error('[kiln] resize', err);
    setStatus(notDone('The picture was not resized.', err), 'error');
  }
}

/** Stage an image element's current state (src/style/attrs) — container or single field. */
function stageImageEl(img, key) {
  img.classList.add('kiln-modified');
  const repeat = img.closest('[data-cms-repeat]');
  if (repeat) { stageContainer(repeat, repeat.getAttribute('data-cms-repeat')); settleOn(img); return; }
  // Its style as the file would hold it: the size it was dragged to, and nothing a script put on it.
  const attrs = { style: ownStyle(img) || '' };
  settleOn(img);
  // The demo keeps the picture that is shown, and not the original it was made from (see addImageWithMaster).
  if (cfg.sandbox) attrs.src = img.getAttribute('src');
  else {
    attrs['data-kiln-master'] = img.getAttribute('data-kiln-master') || '';
    attrs.src = safeUrl(img.getAttribute('data-kiln-src') || img.getAttribute('src'));
  }
  stagePending(key, { attrs });
}

/** The pictures on this page that live on this site: their address, name and size. */
function pageImages() {
  const seen = new Set(), out = [];
  for (const i of document.images) {
    if (i.closest(KILN_CHROME)) continue;
    let u;
    try { u = new URL(i.currentSrc || i.src, location.href); } catch { continue; }
    if (u.origin !== location.origin || !/^https?:$/.test(u.protocol) || seen.has(u.pathname)) continue;
    seen.add(u.pathname);
    out.push({ url: u.pathname, path: u.pathname.slice(1), name: decodeURIComponent(u.pathname.split('/').pop() || 'picture'),
      size: performance.getEntriesByName(u.href)[0]?.encodedBodySize || 0 });
  }
  return out;
}

/** The address of the largest version of a picture that we know of. */
function largestAddress(img) {
  const kept = img.getAttribute('data-kiln-master') || img.getAttribute('data-kiln-src');
  if (kept) return safeUrl(kept);
  return widest(img.getAttribute('srcset')) || img.currentSrc || img.getAttribute('src') || '';
}

/** "Crop": which part of the picture stays, then `put(file)` puts it in place as a chosen file would be. True when it did. */
async function cropPicture(img, put) {
  const from = largestAddress(img);
  let bmp = masterBitmaps.get(from);
  try {
    // An upload that waits for Publish has no address yet: what is shown is read instead.
    if (!bmp) try { bmp = await urlToBitmap(from); } catch { bmp = await urlToBitmap(img.currentSrc || img.src); }
  } catch (err) {
    console.warn('[kiln] crop: the picture could not be read', err);
    setStatus('This picture is kept on another website that does not let it be changed from here. Replace it with your own copy, then crop that.', 'error', { hold: 12000 });
    return false;
  }
  // The dialog does not end the editing of the text a picture stands in (kiln-keeps-edit).
  const cut = await askCrop({ modal: (html, opts) => { const m = modal(html, opts); m.classList.add('kiln-keeps-edit'); return m; }, bmp, place: placeShape(img) });
  if (!cut || !cutsOff(cut, bmp.width, bmp.height) || (!img.isConnected && !reactOn)) return false;   // an app may have drawn it anew: it is put in its place all the same
  try {
    setStatus('Cropping…', 'saving');
    if (await put(await cutOut(bmp, cut, from, canvasToFile)) === false) return false;
    setStatus(cfg.sandbox ? 'The picture is cropped. Publish to save it to your demo.' : 'The picture is cropped. Publish to put it live.', 'saved');
    return true;
  } catch (err) {
    console.error('[kiln] crop', err);
    setStatus(notDone('The picture was not cropped.', err), 'error');
    return false;
  }
}

/** "Replace image…": upload a new picture, or choose one that is already on the site. */
function replaceImage(img, key) {
  const oldAlt = img.getAttribute('alt') || '';
  openImagePicker({
    modal,
    upload: () => pickImage(img, key, () => describeReplaced(img, key, oldAlt)),
    choose: (image) => {
      if (!chooseSiteImage(img, key, image.url, { stagePending, stageContainer, safeUrl, oneFile })) return;
      setStatus(cfg.sandbox ? `“${image.name}” is in place. Publish to save it to your demo` : `“${image.name}” is in place. Publish to put it live`, 'saved');
      describeReplaced(img, key, oldAlt);
    },
    request: cfg.sandbox ? null : (method, path) => state.gh.request(method, path),
    stopped,
    repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '',
    paths: mode === 'editor' ? (state.scope?.paths || null) : null,
    pageImages,
  });
}

/**
 * Says why a file chosen as a picture was not added, and what to do
 * (picture-not-added.js). The file's first bytes are read only now, after the
 * browser has failed with it: asking the file rules first would refuse kinds
 * that work today, such as a BMP.
 */
async function sayPictureNotAdded(file, err) {
  let head;
  try { head = new Uint8Array(await file.slice(0, 48).arrayBuffer()); } catch { /* not readable: said without its first bytes */ }
  setStatus(pictureNotAdded({ name: file.name, size: file.size, head }, err), 'error');
}

function pickImage(img, key, after) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      setStatus('Adding image…', 'saving');
      if (await addImageWithMaster(img, key, file) && after) after();
    } catch (err) {
      console.error('[kiln] image upload', err);
      await sayPictureNotAdded(file, err);
    }
  };
  input.click();
}

// In-memory master bitmaps (url → ImageBitmap) so drag-resize can resample from
// the ORIGINAL even before it's been published (its repo URL isn't live yet).
const masterBitmaps = new Map();

/** Whether any of a canvas is see-through, looked at on a small copy of it. */
function seeThrough(canvas) {
  const small = document.createElement('canvas');
  small.width = small.height = 96;
  const c = small.getContext('2d');
  c.drawImage(canvas, 0, 0, 96, 96);
  const px = c.getImageData(0, 0, 96, 96).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return true;
  return false;
}

/**
 * A canvas as a picture file for the web. WebP where the browser can write
 * it. One that cannot (Safari) hands back PNG whatever was asked for, and a
 * photograph as PNG is ten times the size: there it is JPEG, unless the
 * picture has see-through parts, which only PNG keeps.
 * Returns { blob, base64, ext, type }, named for what was actually made.
 */
async function canvasToFile(canvas, quality = 0.85) {
  const as = (type) => new Promise(r => canvas.toBlob(r, type, quality));
  let blob = await as('image/webp');
  if (!blob || blob.type !== 'image/webp') {
    const jpeg = seeThrough(canvas) ? null : await as('image/jpeg');
    blob = (jpeg && jpeg.type === 'image/jpeg' ? jpeg : null) || blob || await as('image/png');
  }
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[blob.type] || 'png';
  return { blob, base64: btoa(bin), ext, type: blob.type || 'image/png' };
}

/** Re-encode a bitmap, web-optimized, at a target width. Returns { blob, base64, ext, type }. */
async function bitmapToScaled(bmp, targetW) {
  const w = Math.max(1, Math.min(Math.round(targetW), bmp.width));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = Math.round(bmp.height * (w / bmp.width));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvasToFile(canvas);
}

/**
 * The demo keeps a picture in this browser, and a browser gives a site little
 * room. One too big to keep is refused here, with its size and the limit,
 * before anything of it is kept. Returns true when it was refused.
 */
function refusedByDemo(file) {
  const no = cfg.sandbox ? tooBigForDemo(file.blob.size) : null;
  if (no) setStatus(no, 'error');
  return !!no;
}

/**
 * Add/replace an image the way the workflow wants: keep a high-res MASTER
 * (≤2400px, web-optimized) as the original, and display a web-optimized COPY
 * sized to how the image shows on the page. Dragging the corner later makes a
 * fresh copy from the master (so up-sizing stays sharp; the master is never
 * thrown away).
 */
async function addImageWithMaster(img, key, file) {
  const moving = await movingGif(file);
  if (moving) {
    if (cfg.sandbox && refusedByDemo(moving)) return;
    img.removeAttribute('data-kiln-master');   // that was the original of the picture before
    await stageImageSwap(img, key, moving, file.name, { 'data-kiln-master': '' });
    showResizeNow(img, key);
    return true;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.round(img.getBoundingClientRect().width) || 600;
  const bmp = await createImageBitmap(file);
  const masterW = Math.min(bmp.width, 2400);
  const displayW = Math.min(Math.round(cssW * dpr), masterW);

  if (cfg.sandbox) {
    // Demo: no repo. The copy that is shown is kept in this browser, as a data
    // URL. The full-size original is held in memory for this visit only (for
    // dragging the picture bigger): kept in the browser too, as it used to be,
    // it took most of the room there is and a second picture rarely fitted.
    const display = await bitmapToScaled(bmp, displayW);
    if (refusedByDemo(display)) return;
    const master = `/kiln-demo-master-${Date.now().toString(36)}`;   // a name for the picture in memory, not an address
    masterBitmaps.set(master, bmp);
    img.setAttribute('data-kiln-master', master);
    oneFile(img);
    img.src = `data:${display.type};base64,${display.base64}`;
    img.classList.add('kiln-modified');
    const rpt = img.closest('[data-cms-repeat]');
    if (rpt) stageContainer(rpt, rpt.getAttribute('data-cms-repeat'));
    else stagePending(key, { attrs: { src: img.src } });
    showResizeNow(img, key);
    setStatus('Image added. Drag its ● corner to resize, then Publish', 'saved');
    return true;
  }

  const stamp = Date.now().toString(36);
  const root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '';
  // Master (kept forever, referenced by data-kiln-master).
  const master = await bitmapToScaled(bmp, masterW);
  const at = picturesAt(img);
  const masterUrl = `/${at}/master-${stamp}.${master.ext}`;   // named for what the browser made of it
  stageBinary(root + `${at}/master-${stamp}.${master.ext}`, master.base64);
  img.setAttribute('data-kiln-master', masterUrl);
  masterBitmaps.set(masterUrl, bmp);   // so a resize before publish resamples from it
  // Display copy at the on-page size.
  const display = await bitmapToScaled(bmp, displayW);
  const dispUrl = `/${at}/img-${stamp}.${display.ext}`;
  stageBinary(root + `${at}/img-${stamp}.${display.ext}`, display.base64);
  oneFile(img);
  img.src = URL.createObjectURL(display.blob);
  img.setAttribute('data-kiln-src', dispUrl);
  img.classList.add('kiln-modified');
  const repeat = img.closest('[data-cms-repeat]');
  if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
  else stageImageEl(img, key);
  showResizeNow(img, key);
  setStatus('Image added. Drag its ● corner to resize, then Publish', 'saved');
  return true;
}

/**
 * A picture was just put in place of another: its description is asked for
 * (describe-picture.js), with the old one's words to keep, change or clear.
 * The answer is staged with the picture; put away unanswered, nothing changes
 * and the line says the old words are still on it.
 */
async function describeReplaced(img, key, oldAlt) {
  const typed = await askDescription(modal, oldAlt);
  if (!img.isConnected) return;
  // The picture's own toolbar, when it is still open, shows what the picture says now.
  const box = document.querySelector('#kiln-toolbar [data-act="alt"]');
  if (typed === null) {
    if ((img.getAttribute('alt') || '').trim()) setStatus(LATER_WORDS, 'idle', { hold: 9000 });
    return;
  }
  if (box) box.value = typed;
  if (typed === (img.getAttribute('alt') || '')) return;
  img.setAttribute('alt', typed);
  img.classList.add('kiln-modified');
  const repeat = img.closest('[data-cms-repeat]');
  if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
  else stagePending(key, { attrs: { alt: typed } });
  const where = cfg.sandbox ? 'save it to your demo' : 'put it live';
  setStatus(typed ? `The picture and its description are in place. Publish to ${where}.` : `The picture is in place, with no description. Publish to ${where}.`, 'saved');
}

/** An attribute's value as written in HTML, as a person reads it. */
function attrText(v) {
  return String(v).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** Right after an image is added/replaced: put the resize handle on it NOW
 *  (before publish), and keep it until the user clicks elsewhere. */
function showResizeNow(img, key) {
  const handle = enableImageDragResize(img, key);
  img.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const away = (e) => {
    if (e.target === img || e.target.closest('.kiln-img-handle, #kiln-toolbar, #kiln-imgpop, #kiln-modal')) return;
    handle.remove();
    document.removeEventListener('click', away, true);
  };
  setTimeout(() => document.addEventListener('click', away, true), 0);
}

/**
 * Re-encode the CURRENT image at a smaller max dimension (real resampling —
 * the file itself shrinks, not just how it displays), upload the result as a
 * new file, and stage the swap.
 */
async function resampleImage(img, key, maxDim) {
  try {
    setStatus(`Resampling to max ${maxDim}px…`, 'saving');
    const src = img.getAttribute('data-kiln-src') || img.getAttribute('src');
    const res = await fetch(src, { cache: 'no-store' });
    if (!res.ok) throw Object.assign(new Error(`could not fetch current image (${res.status})`), { status: res.status });
    const blob0 = await res.blob();
    const baseName = (src.split('/').pop() || 'image').split('?')[0];
    const scaled = await downscale(new File([blob0], baseName, { type: blob0.type }), maxDim);
    await stageImageSwap(img, key, scaled, baseName);
    setStatus(`Resampled to max ${maxDim}px (${Math.round(scaled.blob.size / 1024)} KB). Publish to put it live`, 'saved');
  } catch (err) {
    console.error('[kiln] resample', err);
    setStatus(notDone('The picture was not made smaller.', err), 'error');
  }
}

/** Shared tail of every image swap: sandbox keeps a data URL; real sites upload
 *  to the repo, preview locally, and stage the future URL. */
async function stageImageSwap(img, key, { blob, base64, ext }, originalName, more = {}) {
  if (cfg.sandbox) {
    if (refusedByDemo({ blob })) return;
    const dataUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${base64}`;
    oneFile(img);
    img.src = dataUrl;
    img.classList.add('kiln-modified');
    const rpt = img.closest('[data-cms-repeat]');
    // Stage the data URL itself so the swap persists across reloads in the
    // visitor's own browser (repeats capture it inside the container HTML).
    if (rpt) stageContainer(rpt, rpt.getAttribute('data-cms-repeat'));
    else stagePending(key, { attrs: { src: dataUrl } });
    setStatus('Image added. Hit Publish to save it to your demo', 'saved');
    return;
  }
  const slug = (String(originalName).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'image');
  const name = `${slug}-${Date.now().toString(36)}.${ext}`;
  const at = picturesAt(img);
  const repoPath = (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${at}/${name}`;
  const urlPath = `/${at}/${name}`;
  stageBinary(repoPath, base64);   // committed with Publish, not now
  // Show the LOCAL image immediately — the real URL only exists after the
  // next deploy, so pointing at it now would render a broken image.
  oneFile(img);
  img.src = URL.createObjectURL(blob);
  img.setAttribute('data-kiln-src', urlPath);
  img.classList.add('kiln-modified');
  const repeat = img.closest('[data-cms-repeat]');
  if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
  else stagePending(key, { attrs: { src: safeUrl(urlPath), ...more } });
  setStatus('Image added. Hit Publish to put it live', 'saved');
}

/** Display-size change (how big it LOOKS — the file is untouched). */
function applyImageSize(img, key, val) {
  if (val === 'orig') { img.style.removeProperty('width'); img.style.removeProperty('height'); }
  else { img.style.width = val; img.style.height = 'auto'; }
  img.classList.add('kiln-modified');
  const repeat = img.closest('[data-cms-repeat]');
  if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
  else stagePending(key, { attrs: { style: ownStyle(img) || '' } });
  settleOn(img);
  setStatus(val === 'orig' ? 'Size reset. Publish to save' : `Width set to ${val}. Publish to save`, 'saved');
}

async function downscale(file, maxDim = 1600) {
  const moving = await movingGif(file);
  if (moving) return moving;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  // Named for what the browser actually produced: one that cannot write WebP
  // gives JPEG, or PNG for a picture with see-through parts (canvasToFile).
  return canvasToFile(canvas);
}

/** Insert an uploaded image at the cursor inside a rich-text field. */
function insertInlineImage(el) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      setStatus('Adding image…', 'saving');
      const { blob, base64, ext, type } = await downscale(file, 1200);
      // Demo sandbox: never touches GitHub — embed the image as a data URL so it
      // shows immediately and survives the sandbox's localStorage round-trip.
      if (cfg.sandbox) {
        if (refusedByDemo({ blob })) return;
        el.focus();
        document.execCommand('insertHTML', false,
          `<img src="data:${type};base64,${base64}" alt="" style="max-width:100%">`);
        const ins = [...el.querySelectorAll('img')].find(i => i.getAttribute('src')?.startsWith(`data:${type};base64,`));
        if (ins) inlineImgPopover(ins);
        setStatus('Image added. Resize it now if you like, then press Done and Publish', 'saved');
        return;
      }
      const slug = (file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'image');
      const name = `${slug}-${Date.now().toString(36)}.${ext}`;
      const at = picturesAt(el);
      const repoPath = (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${at}/${name}`;
      const urlPath = `/${at}/${name}`;
      stageBinary(repoPath, base64);   // committed with Publish, not now
      const blobUrl = URL.createObjectURL(blob);
      masterBitmaps.set(urlPath, await createImageBitmap(blob));   // pre-publish resizes read this
      el.focus();
      document.execCommand('insertHTML', false,
        `<img src="${blobUrl}" data-kiln-src="${urlPath}" alt="" style="max-width:100%">`);
      const ins = el.querySelector(`img[src="${blobUrl}"]`);
      if (ins) inlineImgPopover(ins);
      setStatus('Image added. Resize it now if you like, then press Done and Publish', 'saved');
    } catch (err) {
      console.error('[kiln] inline image', err);
      await sayPictureNotAdded(file, err);
    }
  };
  input.click();
}

/** Upload any file (PDF, doc, …) and return { path, name, size }. Members pages upload into the gated folder. */
function uploadAnyFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return resolve(null);
      if (file.size > UPLOAD_MAX_BYTES) { setStatus(FILE_MESSAGES.size, 'error'); return resolve(null); }
      // Invited editors commit through the worker, which only takes a short list
      // of file types. Say so now, not as a failed Publish later. (The owner's
      // own GitHub token is not limited this way.)
      if (mode === 'editor' && !cfg.sandbox) {
        const problem = uploadProblem(file.name, { size: file.size });
        if (problem) { setStatus(problem.error, 'error'); return resolve(null); }
      }
      // Demo sandbox: hand back an in-browser blob URL instead of committing to
      // GitHub, so the demo can show a working document chip/card/link.
      if (cfg.sandbox) {
        setStatus(`${file.name} added (demo: stays in your browser)`, 'saved');
        return resolve({ path: URL.createObjectURL(file), name: file.name, size: file.size });
      }
      try {
        setStatus(`Uploading ${file.name}…`, 'saving');
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        // Its name, with something of its own after it: "меню.pdf" and "прайс.pdf" both came down to "-.pdf", and a new
        // "menu.pdf" took the place of the one older links open.
        const dot = file.name.lastIndexOf('.'), plain = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const end = dot > 0 ? plain(file.name.slice(dot + 1)) : '';
        const safe = `${plain(dot > 0 ? file.name.slice(0, dot) : file.name).slice(0, 80) || 'file'}-${Date.now().toString(36)}${end && `.${end}`}`;
        const gated = inMembersArea(location.pathname);
        const dir = gated ? 'members/files' : 'assets/files';
        const repoPath = (cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '') + `${dir}/${safe}`;
        stageBinary(repoPath, btoa(bin));   // committed with Publish, not now
        setStatus(`${file.name} added ✓${gated ? ' (members-only)' : ''} It goes live with your next Publish`, 'saved');
        resolve({ path: `/${dir}/${safe}`, name: file.name, size: file.size, waits: repoPath });
      } catch (err) {
        console.error('[kiln] file upload', err);
        setStatus(notDone('The file was not uploaded.', err), 'error');
        resolve(null);
      }
    };
    input.click();
  });
}

/**
 * Upload a document and insert it at the cursor as a text link, a chip, or a
 * card (the .kiln-doc styles ship in kiln-features.js for visitors).
 */
async function insertDocument(el, savedRange) {
  const key = el.getAttribute('data-cms');
  const up = await uploadAnyFile();
  if (!up) return;
  const pretty = up.size > 1024 * 1024 ? `${(up.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(up.size / 1024))} KB`;
  const ext = (up.name.split('.').pop() || 'file').toUpperCase();
  const m = modal(`
    <h3>How should the document appear?</h3>
    <label>Label <input type="text" id="kiln-doc-label" value="${escapeHtml(up.name)}"></label>
    <div class="kiln-roles">
      <label class="kiln-role"><input type="radio" name="kiln-doc-kind" value="link" checked>
        <span><strong>Text link</strong><br><small>Reads like a normal link in the sentence.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-doc-kind" value="chip">
        <span><strong>Chip</strong><br><small>A small bordered button with a 📄 icon.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-doc-kind" value="card">
        <span><strong>Card</strong><br><small>A block with the name and file details (${escapeHtml(ext)} · ${escapeHtml(pretty)}).</small></span></label>
    </div>
    <h4>When clicked</h4>
    <div class="kiln-roles">
      <label class="kiln-role"><input type="radio" name="kiln-doc-open" value="view" checked>
        <span><strong>Open in a new tab</strong><br><small>Views the file in the browser (PDFs, images).</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-doc-open" value="download">
        <span><strong>Download</strong><br><small>Saves the file to their device.</small></span></label>
    </div>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-doc-go">Insert</button>
    </div>`, { onClose: () => {
    // Not inserted after all: the file does not wait for Publish either.
    if (!up.waits || !state.pendingBinaries.delete(up.waits)) return;
    refreshPublishButton();
    setStatus(`${up.name} was not added.`, 'idle');
  } });
  m.querySelector('#kiln-doc-go').onclick = () => {
    const label = escapeHtml(m.querySelector('#kiln-doc-label').value.trim() || up.name);
    const kind = m.querySelector('input[name="kiln-doc-kind"]:checked').value;
    const openMode = m.querySelector('input[name="kiln-doc-open"]:checked').value;
    const href = escapeHtml(safeUrl(up.path));
    const behave = openMode === 'download' ? ' download' : ' target="_blank" rel="noopener"';
    const html = kind === 'link' ? `<a href="${href}"${behave}>${label}</a>`
      : kind === 'chip' ? `<a href="${href}" class="kiln-doc kiln-doc-chip"${behave}>📄 ${label}</a>`
      : `<a href="${href}" class="kiln-doc kiln-doc-card"${behave}><strong>${label}</strong><br><small>${escapeHtml(ext)} · ${escapeHtml(pretty)}</small></a>`;
    m.remove();
    // Insert directly via the DOM (not execCommand) — by the time this runs the
    // field may have left edit mode (interacting with this modal committed it),
    // so we can't rely on a live selection. Insert at the saved range if it's
    // still valid, else append to the field, then re-stage the field ourselves.
    const frag = document.createRange().createContextualFragment(html + '&nbsp;');
    let inserted = false;
    if (savedRange && el.contains(savedRange.startContainer)) {
      try { savedRange.collapse(false); savedRange.insertNode(frag); inserted = true; } catch { /* fall through */ }
    }
    if (!inserted) el.appendChild(frag);
    // Persist it: stage the field's new committed HTML (works whether or not it's
    // still the active edit).
    const repeat = el.closest('[data-cms-repeat]');
    if (repeat) stageContainer(repeat, repeat.getAttribute('data-cms-repeat'));
    else stagePending(key, { html: committedHtml(el, false) });
    el.classList.add('kiln-modified');
    setStatus('Document inserted. Publish when ready', 'saved');
  };
}

// ─── Publish ─────────────────────────────────────────────────────────────────

function flattenPending() {
  const edits = [];
  for (const [key, v] of state.pending) {
    if (v.html !== undefined) edits.push({ key, html: v.html });
    for (const [attr, value] of Object.entries(v.attrs || {})) edits.push({ key, attr, value });
  }
  return edits;
}

/**
 * Post-handoff clearing shared by schedule and suggest: the staged edits now
 * live elsewhere (a worker schedule / suggestion), so retire the stage, the
 * crash-recovery copy, the undo history (⌘Z must not revert the DOM out from
 * under an already-handed-off edit) and the modified markers.
 */
/** What waits on this page now, to compare with after it was sent (retireStaged). */
const stagedNow = () => new Map([...state.pending].map(([key, entry]) => [key, JSON.stringify(entry)]));

/**
 * The edits that were sent off (a suggestion, a schedule) are put away. `sent`
 * is stagedNow() from the moment of sending: what was typed while the sending
 * was under way was not in it, so it goes on waiting here.
 */
function retireStaged(sent = null) {
  const later = sent ? [...state.pending].filter(([key, entry]) => sent.get(key) !== JSON.stringify(entry)) : [];
  state.pending.clear();
  clearSavedPending();
  forgetEditHistory();
  for (const [key, entry] of later) state.pending.set(key, entry);
  if (later.length) savePendingToStorage();
  document.querySelectorAll('.kiln-modified').forEach(el => { if (!state.pending.has(el.getAttribute('data-cms'))) el.classList.remove('kiln-modified'); });
  // Source edits never ride a schedule/suggestion — any still pending keep
  // their modified markers (the blanket sweep above just removed them).
  for (const ref of state.pendingSource.keys()) syncSourceDom(ref);
  refreshPublishButton();
}

// ─── The publish sheet: what will change, before it changes ──────────────────

/** The value an attribute had before this session touched it. */
function attrBefore(key, attr) {
  for (const entry of editHistory.undo) {
    for (const st of entry.steps) if (st.key === key && st.attrsBefore && attr in st.attrsBefore) return st.attrsBefore[attr];
  }
  return state.undoBaseAttrs.get(key)?.[attr];
}

/** Leave one staged edit out: the page goes back, and Undo brings the edit back. */
function dropPending(key) {
  const entry = state.pending.get(key);
  if (!entry) return;
  const step = { key, prevEntry: JSON.parse(JSON.stringify(entry)), nextEntry: undefined };
  if (entry.html !== undefined) { step.beforeHtml = entry.html; step.afterHtml = state.undoBase.get(key); }
  if (entry.attrs) {
    step.attrsBefore = { ...entry.attrs };
    step.attrsAfter = {};
    for (const a of Object.keys(entry.attrs)) step.attrsAfter[a] = attrBefore(key, a);
  }
  applyUndoStep(step, 'after');
  pushUndoEntry({ steps: [step] });
  refreshPublishButton();
}

const STRUCTURAL_WORDS = {
  annotate: ['Made editable', 'plain'], remove: ['No longer editable', 'plain'],
  removeSection: ['Removed', 'remove'], insertAfter: ['Added', 'add'], appendMain: ['Added', 'add'], replaceForm: ['Changed', 'change'], swapForm: ['Made to work', 'change'], removeForm: ['Removed', 'remove'], frame: ['Changed', 'change'],
};

/**
 * How many things the publish sheet would list now: the number every Publish
 * control shows. Counted from the same rows the sheet draws, so the two can
 * never disagree; a list with a block added, another moved and a price
 * changed is three, where it used to be one however much had changed in it.
 */
function changeCount() {
  try { return countChanges(publishItems({ light: true })); }
  catch (err) { console.warn('[kiln] the edits could not be counted', err); return state.pending.size + state.pendingSource.size + state.pendingStructural.length; }
}

/**
 * One row per unpublished edit, for the publish sheet. Reads state, changes
 * nothing. `light`: only what the count needs. Which parts a row has is
 * decided from the HTML alone either way; laying text out on the page to read
 * it as a person does is for showing it, and is skipped.
 */
function publishItems({ light = false } = {}) {
  const items = [];
  const shown = (key, html) => (light ? plainText(html) : renderedText(key, html));
  // A list's blocks, read as they are staged. What a block was and what it is
  // now are read the same way, so a block nobody changed is never counted as
  // changed because the cleaner takes a drawing out of one reading and not the other.
  const blocksOf = (html, list) => {
    const box = document.createElement(list ? list.tagName : 'div');
    box.innerHTML = String(html ?? '');
    try { tidyBlocks(box); } catch { /* a list in an element the cleaner will not start from: read as it is */ }
    return [...box.children].map(c => c.outerHTML);
  };
  // The words in a part that is still open are read as if it had been left
  // (withOpenBox): the number on Publish is right while a person types (typing-counts.js).
  for (const [key, v] of withOpenBox(state.pending)) {
    const el = elementForKey(key);
    const isList = !!el && el.getAttribute('data-cms-repeat') === key;
    const parts = [], images = [], warnings = [], links = [];
    let afterText = null;
    if (v.html !== undefined) {
      const baseHtml = state.undoBase.get(key) ?? '';
      if (isList) {
        // Every change is named: what was added, removed and moved, and each block that was changed, by its name.
        const wasBlocks = blocksOf(baseHtml, el), nowBlocks = blocksOf(v.html, el);
        const ch = listChanges(wasBlocks, nowBlocks);
        for (const n of ch.added) parts.push({ type: 'note', tone: 'add', text: `Added: ${n}` });
        for (const n of ch.removed) parts.push({ type: 'note', tone: 'remove', text: `Removed: ${n}` });
        if (ch.moved) parts.push({ type: 'note', text: 'The order changed.' });
        const liveBlocks = el ? [...el.children].filter(c => c.classList.contains('kiln-repeat-item')) : [];
        for (const c of ch.changed) {
          let said = false;
          if (c.before !== c.after) {
            parts.push({ type: 'text', name: c.name, before: shown(key, wasBlocks[c.from]), after: shown(key, nowBlocks[c.to]) });
            said = true;
          }
          // the same slot in the block, a different picture
          const was = imageSources(wasBlocks[c.from]), now = imageSources(nowBlocks[c.to]);
          const live = liveBlocks[c.to] ? [...liveBlocks[c.to].querySelectorAll('img')] : [];
          if (was.length === now.length) now.forEach((img, i) => {
            if (was[i].src !== img.src) {
              parts.push({ type: 'image', name: c.name, before: was[i].src, after: live[i]?.currentSrc || live[i]?.src || img.src });
              said = true;
            }
            // its description, said beside the picture it describes
            if ((was[i].alt ?? '') !== (img.alt ?? '')) {
              parts.push({ type: 'text', name: 'Picture description', before: attrText(was[i].alt ?? ''), after: attrText(img.alt ?? '') });
              said = true;
            }
          });
          // neither words nor a picture: a link's address, a tag, a size
          if (!said) parts.push({ type: 'note', text: `Changed: ${c.name}` });
        }
      } else {
        const before = plainText(baseHtml);
        afterText = plainText(v.html);
        if (before !== afterText) { afterText = shown(key, v.html); parts.push({ type: 'text', before: shown(key, baseHtml), after: afterText }); }
      }
      // pictures inside the edited HTML: which are new (for the warnings), and in a field the same slot with a different picture
      const was = imageSources(baseHtml), now = imageSources(v.html);
      const live = el ? [...el.querySelectorAll('img')].filter(i => !i.closest(KILN_CHROME)) : [];
      now.forEach((img, i) => {
        const changed = was.length === now.length ? was[i].src !== img.src : !was.some(w => w.src === img.src);
        if (changed && was.length === now.length && !isList) parts.push({ type: 'image', before: was[i].src, after: live[i]?.currentSrc || live[i]?.src || img.src });
        images.push({ alt: img.alt, changed, n: i, file: fileOf(img.src) });
      });
      links.push(...linkProblems(v.html, location.origin));
    }
    if (v.attrs) {
      const a = v.attrs;
      if ('src' in a) {
        parts.push({ type: 'image', before: attrBefore(key, 'src') || '', after: el?.currentSrc || el?.getAttribute('src') || a.src });
        images.push({ alt: a.alt ?? el?.getAttribute('alt'), changed: true, n: null, file: fileOf(a.src) });
      }
      if ('alt' in a && (attrBefore(key, 'alt') ?? '') !== a.alt) parts.push({ type: 'text', name: 'Picture description', before: attrBefore(key, 'alt') ?? '', after: a.alt });
      if ('href' in a) {
        parts.push({ type: 'text', name: 'Link goes to', before: attrBefore(key, 'href') ?? '', after: a.href });
        links.push(...linkProblems(`<a href="${escapeHtml(a.href)}">${escapeHtml(el?.innerText || 'this link')}</a>`, location.origin).map(l => ({ ...l, n: null })));
      }
      // a resize on its own; a new picture brings its own size along and needs no second line
      if (!('src' in a) && Object.keys(a).some(n => !['alt', 'href', 'data-kiln-src'].includes(n))) parts.push({ type: 'note', text: 'Size or layout changed.' });
    }
    if (!parts.length) parts.push({ type: 'note', text: 'Changed.' });
    for (const w of itemWarnings({ tag: isList ? '' : el?.tagName, afterText, images })) warnings.push({ ...w, fixes: light ? [] : fixesFor(key, w) });
    for (const l of links) {
      if (l.problem === 'empty') warnings.push({ kind: 'link', text: `The link “${l.text}” goes nowhere.`, fixes: linkFixes(key, l) });
      else if (l.problem === 'anchor') {
        const id = safeDecode(l.href.slice(1));
        if (!document.getElementById(id) && !document.getElementsByName(id).length) {
          const part = light ? null : meantPart(id, [...document.querySelectorAll('[id]')].filter(n => !n.closest(KILN_CHROME)).map(n => n.id));
          warnings.push({ kind: 'link', text: `The link “${l.text}” points to a part of this page that is not there.`, fixes: linkFixes(key, l, part ? `#${encodeURIComponent(part)}` : null) });
        }
      }
    }
    items.push({ id: key, key, label: readableName(key), parts, warnings, links: links.filter(l => l.problem === 'check'), drop: () => dropPending(key) });
  }
  for (const [ref, v] of state.pendingSource) {
    const rf = state.sourceFields?.get(ref);
    const was = state.sourceBase.get(ref) ?? '';
    const attr = rf?.attrEls?.[0]?.attr;
    let parts;
    if (rf?.hidden && v.note) parts = [{ type: 'note', tone: 'plain', text: v.note }];
    else if (rf?.attr) parts = sheetParts(rf.attr, { was, value: v.value, before: rf.displays?.get(was) || rf.attrEls?.[0]?.shown || v.drawn, after: v.display || rf.displays?.get(v.value) || v.value });
    else if (rf?.picture) parts = [{ type: 'image', before: rf.shownDisplay || rf.pictureWas?.[0]?.src || '', after: v.display || '' }, { type: 'note', tone: 'plain', beside: true, text: `New picture: ${pictureName(v.value)}` }];
    else if (attr === 'alt') parts = [{ type: 'text', name: 'Picture description', before: was, after: String(v.value ?? '') }];
    else if (attr === 'href' || (rf?.parsed?.type === 'url' && rf.els.some(el => el.tagName === 'A'))) parts = [{ type: 'text', name: 'Link goes to', before: was, after: String(v.value ?? '') }];
    else if (v.md && v.words === rf?.richWords) parts = [{ type: 'note', tone: 'plain', text: 'The formatting changed: the words are the same.' }];
    else parts = [{ type: 'text', before: v.md ? (rf?.richWords ?? '') : was, after: v.md ? (v.words ?? '') : v.value }];
    items.push({ id: 'source:' + ref, key: null, sourceRef: ref, label: sourceName(ref), parts, warnings: [],
      drop: () => { swapUpload(state.pendingSource.get(ref)); state.pendingSource.delete(ref); syncSourceDom(ref); refreshPublishButton(); } });
  }
  state.pendingStructural.forEach((op, i) => {
    const [word, tone] = STRUCTURAL_WORDS[op.op] || ['Changed', 'plain'];
    const at = editHistory.undo.findIndex(e => e.steps.some(st => (st.structural && st.structural.op === op) || (op.op === 'swapForm' && st.formSwap?.op === op) || (op.op === 'frame' && st.frame?.op === op)));
    items.push({ id: 'structure:' + i, key: op.key, ...(op.op === 'frame' ? { ...frameRow(op), warnings: [] } : { label: op.op === 'swapForm' ? 'Form' : op.name ? 'New section' : readableName(op.key),
      parts: [{ type: 'note', tone, text: `${word}: ${op.name || humanizeKey(op.key) || 'a section'}` }], warnings: [] }),
      drop: at === -1 ? null : () => {
        const [entry] = editHistory.undo.splice(at, 1);
        for (const st of [...entry.steps].reverse()) applyUndoStep(st, 'before');
        updateUndoUi();
        refreshPublishButton();
      } });
  });
  return items;
}

const safeDecode = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
const fileOf = (src) => safeDecode(String(src || '').split(/[?#]/)[0].split('/').pop()).slice(0, 40);

/** A part's HTML as it will be published, with each picture that is not uploaded yet shown from this browser, as `el` on the page shows it. */
function withPreviews(el, html) {
  const here = new Map([...(el?.querySelectorAll('img[data-kiln-src]') || [])].map(i => [i.getAttribute('data-kiln-src'), i.src]));
  if (!here.size || !html) return html;
  const box = document.createElement('template');
  box.innerHTML = html;
  for (const img of box.content.querySelectorAll('img')) {
    const at = img.getAttribute('src');
    if (!here.has(at)) continue;
    img.setAttribute('data-kiln-src', at);
    img.src = here.get(at);
    img.removeAttribute('srcset');
  }
  return box.innerHTML;
}

/** Change an edit that is waiting, from the publish sheet: on the page, in what will be published, and as one step Undo takes back. */
function amendPending(key, { html, attrs }) {
  const entry = state.pending.get(key);
  if (!entry) return;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const step = { key, prevEntry: copy(entry), nextEntry: copy(entry) };
  if (html !== undefined) {
    const el = elementForKey(key);
    step.nextEntry.html = html; step.beforeHtml = withPreviews(el, entry.html); step.afterHtml = withPreviews(el, html);
  }
  if (attrs) {
    step.nextEntry.attrs = { ...(entry.attrs || {}), ...attrs };
    step.attrsBefore = {};
    for (const a of Object.keys(attrs)) step.attrsBefore[a] = entry.attrs && a in entry.attrs ? entry.attrs[a] : attrBefore(key, a);
    step.attrsAfter = { ...attrs };
  }
  applyUndoStep(step, 'after');
  pushUndoEntry({ steps: [step] });
  refreshPublishButton();
}

/** What the sheet offers for a picture without a description, and for a heading left empty (warning-fixes.js). */
function fixesFor(key, w) {
  if (w.kind === 'empty-heading') return [{ label: 'Put its words back', run: () => dropPending(key) }];
  if (w.kind !== 'no-alt' || w.n === undefined) return [];
  return [{ label: 'Describe it', ask: { label: 'What is in the picture?', placeholder: 'A loaf of rye bread' },
    run: (text) => amendPending(key, w.n === null ? { attrs: { alt: text } } : { html: withAlt(state.pending.get(key)?.html, w.n, text) }) }];
}

/** What it offers for a link that leads nowhere: the address that was surely meant (`better`), and the link taken off or its old address back. */
function linkFixes(key, l, better = null) {
  const now = () => state.pending.get(key)?.html;
  const own = l.n === null, old = own ? attrBefore(key, 'href') : null;
  return [
    ...(better ? [{ label: `Link to ${safeDecode(better)}`, run: () => amendPending(key, own ? { attrs: { href: better } } : { html: withHref(now(), l.n, better) }) }] : []),
    ...(own ? (old && old !== l.href ? [{ label: 'Put the old address back', run: () => amendPending(key, { attrs: { href: old } }) }] : [])
      : [{ label: 'Take the link off', run: () => amendPending(key, { html: withoutLink(now(), l.n) }) }]),
  ];
}

const linkSeen = new Map();   // address → true (answers) | false (404), for this page load
/** Whether this site has something at an address: true, false (404), or null when it cannot be told. */
async function siteHas(address) {
  if (linkSeen.has(address)) return linkSeen.get(address);
  try {
    const res = await fetch(address, { method: 'HEAD', cache: 'no-store' });
    linkSeen.set(address, res.status !== 404);
    return linkSeen.get(address);
  } catch { return null; /* offline or blocked: say nothing rather than guess */ }
}
/** Slow warnings: ask this site whether each internal link in an edit exists. */
function checkEditedLinks(items, add) {
  let budget = 8;
  for (const item of items) {
    for (const l of item.links || []) {
      let url;
      try { url = new URL(l.href, location.href); } catch { continue; }
      if (url.origin !== location.origin) continue;
      const address = url.origin + url.pathname;
      if (!linkSeen.has(address) && budget-- <= 0) return;
      siteHas(address).then(async (there) => {
        if (there !== false) return;
        // A page that is surely the one that was meant is offered, once it is seen to answer.
        let better = null;
        const page = meantPage(url.pathname, await listSitePages().catch(() => []), cfg.root || '');
        for (const t of page?.tries || []) if (await siteHas(url.origin + t) === true) { better = t + url.hash; break; }
        add(item.id, { kind: 'link', text: `The link “${l.text}” goes to ${safeDecode(url.pathname)}, which is not on this site.`, fixes: linkFixes(item.key, l, better) });
      });
    }
  }
}

/**
 * The edits that wait on this page, as phone-look.js puts them into the page's
 * file: what each part held before and what it holds now. A picture that is
 * not uploaded yet is shown from this browser, as it is on the page.
 */
function editsForPhone() {
  const quoted = (v) => `"${String(v).replace(/["\\]/g, '\\$&')}"`;
  const out = [];
  for (const [key, v] of withOpenBox(state.pending)) {
    const el = elementForKey(key);
    const name = el?.getAttribute('data-cms-repeat') === key ? 'data-cms-repeat' : 'data-cms';
    const before = {}, after = {};
    if (v.html !== undefined) {
      before.html = state.undoBase.get(key) ?? null;
      after.html = withPreviews(el, v.html);
    }
    if (v.attrs) {
      before.attrs = Object.fromEntries(Object.keys(v.attrs).map(a => [a, attrBefore(key, a)]));
      after.attrs = { ...v.attrs, ...('src' in v.attrs && el?.src ? { src: el.src } : {}) };
    }
    out.push({ id: key, sel: `[${name}=${quoted(key)}]`, before, after });
  }
  for (const [ref, v] of state.pendingSource) {
    const f = state.sourceFields?.get(ref);
    if (!f?.els?.length || f.hidden || f.picture || v.md || f.els.some(el => el.children.length)) continue;   // plain words only
    out.push({ id: 'source:' + ref, sel: `[${SOURCE_ATTR}=${quoted(ref)}]`, before: { text: f.shown }, after: { text: String(v.value ?? '') } });
  }
  return out;
}
/** The look on a phone, for somebody who edits on a wide screen: on a phone the page itself shows it. */
function phoneFor() {
  if (isMobileEditor() || (!editsForPhone().length && !state.pendingStructural.length)) return null;
  phoneLooker ||= phoneLook({ address: () => location.href.split('#')[0], parts: editsForPhone,
    drawn: reactOn ? () => drawnPage(document, `${KILN_CHROME},style[data-kiln]`) : null,
    // Sections added or taken out, and forms made to work, as Publish will write them (a form Kiln does not keep yet too).
    file: (html) => applyStructural(html, state.pendingStructural.map(({ form, ...op }) => op)),
    pictures: () => new Map([...document.querySelectorAll('img[data-kiln-src]')].map(i => [i.getAttribute('data-kiln-src'), i.src])) });
  return phoneLooker;
}

/** Every Publish control comes here: show what will change, then publish it. */
function requestPublish() {
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  if (sourceActive) commitSourceEdit();
  const anything = () => state.pending.size || state.pendingSource.size || state.pendingBinaries.size || state.pendingStructural.length || state.restoring;
  // "Several pages together", with other pages waiting: Publish is for the whole set.
  const together = way() === 'together' && otherWaiting().length > 0;
  if (!anything() && !together) return;
  if (mode === 'editor' && state.scope?.mode === 'review') return;
  if (together) return publishTogether();
  if (previewOff(localStorage)) return publish();
  const suggest = isSuggestMode();
  openPublishSheet({
    modal, suggest,
    items: () => publishItems(),
    count: changeCount,
    label: (n) => (suggest ? 'Send for review' : publishLabel(n)),
    lead: () => (restoreWaiting() && !suggest ? restoreSheetLine(state.restoring) : ''),
    extra: () => {
      const rows = state.pending.size + state.pendingSource.size + state.pendingStructural.length;
      const n = state.pendingBinaries.size;
      if (suggest && (n || state.pendingStructural.length)) return 'A suggestion carries text edits only. New pictures and added sections stay here until an owner publishes them.';
      return n && !rows ? `${n} uploaded file${n > 1 ? 's' : ''} will be added to the site.` : '';
    },
    checks: (items, add) => {
      checkEditedLinks(items, add);
      phoneFor()?.check(items.map(i => i.id), (id, kind) => add(id, { kind: 'phone', phone: true, text: saysTrouble(kind) }));
    },
    phone: phoneFor(),
    jump: (item) => {
      document.querySelector('#kiln-modal [data-close]')?.click();
      const el = item.key ? elementForKey(item.key) : sourceFieldEls(state.sourceFields?.get(item.sourceRef))[0];
      if (!el && reactOn) sayWhereReact(item.sourceRef);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('kiln-flash');
      setTimeout(() => el.classList.remove('kiln-flash'), 1600);
      setTimeout(() => { try { el.click(); } catch { /* not clickable: the flash shows where it is */ } }, 350);
    },
    publish: (note) => publish({ note }),
    onChange: guideSync,
    // the line typed for a publish that was stopped, or brought back after signing in again
    note: keptNote,
  });
}

// ─── "Waiting on other pages": the edits waiting on several pages, as one commit ──
// The default way of working stays "one page at a time": this is a menu item,
// shown only while other pages of this site hold edits in this browser. Its
// sheet (publish-sheet.js openSetSheet) lists them by page and publishes them
// through publish-set.js as one commit. publishNow is not used and not changed.

/** Where a tab that published or dropped a set says which parts went, for other tabs (the storage event). */
function setDoneKey() { return `kiln_set_done:${cfg.repo}`; }

function mayPublishSet() {
  return !cfg.sandbox && !!cfg.repo && !!state.gh && !isSuggestMode() && !(mode === 'editor' && state.scope?.mode === 'review');
}

/**
 * This browser's way of working: 'together' ("Several pages together") or
 * 'one' ("One page at a time", the default). Always 'one' in the demo and for
 * a person who may only suggest or only comment (waiting.js wayNow).
 */
function way() {
  let store = null;
  try { store = localStorage; } catch { /* storage blocked: one page at a time */ }
  return wayNow(store, wayWho());
}
function wayWho() {
  return { sandbox: !!cfg.sandbox, suggest: isSuggestMode(), review: mode === 'editor' && state.scope?.mode === 'review' };
}

/** The pictures kept beside a page's edits, for as long as those edits are kept in this way of working (pending-files.js). */
function keptFiles(page) {
  return keptFilesFor(page, Date.now(), keptFor(way()));
}

/**
 * "Several pages together": leaving needs no "Leave site?" question. The copy
 * is read back from storage, never taken as written (waiting.js leaveIsSafe).
 */
function leaveProven(edits) {
  if (way() !== 'together' || !keptReady) return false;
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(pendingStorageKey())); } catch { return false; }
  return leaveIsSafe({ way: 'together', stored, edits, source: state.pendingSource, typed: state.typed || null,
    path: state.page?.path || null, structural: state.pendingStructural.length, restoring: !!state.restoring,
    pictures: [...state.pendingBinaries.keys()], kept: keptSure });
}

/** The saved copy could not be written: said once per page load, in "Several pages together" (where leaving otherwise asks nothing). */
function noRoom() {
  if (noRoom.said || way() !== 'together') return;
  noRoom.said = true;
  setStatus(NO_ROOM_TEXT, 'error', { hold: 12000 });
}

/**
 * "Several pages together": what the Publish button says and counts while
 * other pages hold waiting edits, or null when none do. `label` is '' for
 * today's words (edits on this page only).
 */
function acrossNow() {
  const others = otherWaiting();
  if (!others.length) return null;
  const entries = setEntries();
  const pages = firstPages(entries, null).length;
  const edits = entries.reduce((n, e) => n + (e.here ? changeCount() : Object.keys(e.copy.edits).length), 0);
  const here = entries.some(e => e.here);
  return { label: togetherLabel({ edits, pages, here }), total: edits + (here ? 0 : changeCount()) };
}

/**
 * "Several pages together": Publish opens the sheet of the whole set. With
 * "Publish without the preview" ticked the set is sent at once; a conflict
 * still asks, and anything that stops it opens the sheet to say so. A page
 * with a change a set cannot carry, or a set over the invited editor's
 * limit, opens the sheet as well.
 */
function publishTogether() {
  if (!previewOff(localStorage) || (hereHasAnything() && !thisPageJoins()) || setLimitLine()) return openWaitingSheet();
  return whileSending(() => runSet('', {
    step: (text) => setStatus(text, 'saving'),
    stop: (text, next = null) => openWaitingSheet({ text, next }),
  }));
}

/**
 * The signed-in person, as the edits they leave waiting are marked
 * (saved-edits.js copyIsMine): a one-way mark (personMark) of the owner's
 * login or address, or of the name an invited editor's sign-in carries (the
 * browser is given no address for them), never the name itself, since the
 * copies outlast the sign-in in this browser. '' when it is not known, and in
 * the demo.
 */
function signedInAs() {
  return cfg.sandbox ? '' : personMark(mode === 'editor' ? 'editor' : 'owner', state.user);
}

/** The other pages of this site with this person's edits waiting in this browser. */
function otherWaiting() {
  if (!mayPublishSet()) return [];
  try {
    return waitingPages(localStorage, cfg.repo, { keep: keptFor(way()), me: signedInAs(), except: [pendingStorageKey().slice(`kiln_pending:${cfg.repo}:`.length)] })
      .filter(p => !(p.path && p.path === state.page?.path));
  } catch { return []; }
}

function readSaved(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

/** This page's staged edits can go in a set: text, attributes and new pictures only (set-sheet.js canJoinSet). */
function thisPageJoins() {
  return state.pending.size > 0 && canJoinSet({ path: state.page?.path, structural: state.pendingStructural.length, restoring: !!state.restoring, source: state.pendingSource.size });
}

function hereHasAnything() {
  return !!(state.pending.size || state.pendingSource.size || state.pendingBinaries.size || state.pendingStructural.length || state.restoring);
}

/**
 * Say to other tabs which parts of which copies went (published or dropped),
 * with each value that went (`values`, copy key → { part: value }): a tab
 * stops showing a part as waiting only when its own value is that one
 * (set-sheet.js otherTabClears). The notice is taken away at once, so the
 * values are not left in storage; other tabs have heard it by then.
 */
function tellOtherTabs(pages, how, values = {}) {
  const ts = Date.now();
  try { localStorage.setItem(setDoneKey(), JSON.stringify({ ts, how, pages, values })); }
  catch {
    // No room for the values: the notice goes without them, and the other tab keeps its parts waiting.
    try { localStorage.setItem(setDoneKey(), JSON.stringify({ ts, how, pages })); } catch { /* storage blocked: the other tab reads the copy when it next writes */ }
  }
  try { localStorage.removeItem(setDoneKey()); } catch {}
}

/** The rows of a page that is not open, from its saved copy. Every value is shown as text. */
function savedRows(p, saved, held) {
  const more = savedMore(saved);
  const rows = [];
  for (const [key, e] of Object.entries(saved?.edits || {})) {
    if (!e || typeof e !== 'object') continue;
    // A held-back change shows its name and why it waits: never what its code would put on the page.
    if (held.includes(key)) {
      rows.push({ id: `${p.key}\n${key}`, key, label: readableName(key), parts: [{ type: 'note', tone: 'remove', text: HELD_TEXT }], warnings: [], drop: () => dropSavedKey(p, key) });
      continue;
    }
    // The last set left this change waiting because its new picture is gone from this browser: the row says so.
    if (picturesGone().has(`${p.key}\n${key}`)) {
      rows.push({ id: `${p.key}\n${key}`, key, label: readableName(key), parts: [{ type: 'note', tone: 'remove', text: PICTURE_GONE_TEXT }], warnings: [], drop: () => dropSavedKey(p, key) });
      continue;
    }
    const parts = [];
    if (typeof e.html === 'string') {
      const was = more[key]?.was;
      parts.push(typeof was === 'string' ? { type: 'text', before: plainText(was), after: plainText(e.html) }
        : { type: 'note', tone: 'plain', text: `Now reads: ${plainText(e.html).slice(0, 300)}` });
    }
    for (const [attr, value] of Object.entries(e.attrs && typeof e.attrs === 'object' ? e.attrs : {})) {
      if (attr === 'src') parts.push({ type: 'note', tone: 'plain', text: `New picture: ${pictureName(String(value))}` });
      else parts.push({ type: 'text', name: attr === 'href' ? 'Link goes to' : attr === 'alt' ? 'Picture description' : humanizeKey(attr), before: '', after: String(value ?? '') });
    }
    rows.push({ id: `${p.key}\n${key}`, key, label: readableName(key), parts, warnings: [], drop: () => dropSavedKey(p, key) });
  }
  return rows;
}

/**
 * The changes of pages that are not open which a set left waiting because
 * their new picture is gone from this browser (publish-set.js 'picture_gone'),
 * as `${the copy's key}\n${the part}`. Handed what a set left and the pages
 * it was built from, it brings those pages up to date first. Kept on the
 * function, not in a module variable: nothing has to be set before boot.
 */
function picturesGone(left = null, going = []) {
  const at = picturesGone.at || (picturesGone.at = new Set());
  if (left) {
    for (const e of going) for (const id of [...at]) if (id.startsWith(`${e.key}\n`)) at.delete(id);
    for (const l of left) if (l.reason === 'picture_gone') for (const e of going) if (!e.here && e.path === l.path) at.add(`${e.key}\n${l.key}`);
  }
  return at;
}

/** Drop one waiting change of a page that is not open. */
function dropSavedKey(p, key) {
  const saved = readSaved(p.key);
  const out = withoutKeys(saved, [key]);
  try {
    if (out) localStorage.setItem(p.key, JSON.stringify(out));
    else { dropPage(localStorage, cfg.repo, p.at); forgetFiles(p.key).catch(() => {}); }
  } catch { /* storage blocked: nothing was dropped */ }
  tellOtherTabs({ [p.key]: [key] }, 'dropped', { [p.key]: noticeValues(saved?.edits, [key]) });
  refreshPublishButton();
}

/** Drop every waiting change of a page that is not open, after asking with Kiln's own dialog. */
async function askDropPage(p) {
  if (!(await askFirst(modal, dropPageCopy(p.count, p.title || p.url || p.path)))) return false;
  const edits = readSaved(p.key)?.edits || {};
  const keys = Object.keys(edits);
  if (dropPage(localStorage, cfg.repo, p.at)) forgetFiles(p.key).catch(() => {});
  tellOtherTabs({ [p.key]: keys }, 'dropped', { [p.key]: noticeValues(edits, keys) });
  refreshPublishButton();
  return true;
}

/** The same for words of a page that is not open here: beside what the part held before. The page's file has the last word when the set is planned. */
const restorable = (html, file) => safeToRestore(html, null, file);

/** The sheet's pages, this page first when it has edits. */
function setGroups() {
  const groups = [];
  if (hereHasAnything()) {
    groups.push({ id: 'here', here: true, title: document.title || 'This page', address: location.pathname, ago: 'on this page now',
      own: thisPageJoins() ? '' : OWN_PUBLISH_TEXT, items: publishItems() });
  }
  for (const p of otherWaiting()) {
    const saved = readSaved(p.key);
    if (!saved) continue;
    const { held } = holdBack(saved, restorable);
    groups.push({ id: p.key, title: p.title || p.url || p.path, address: p.url || p.path, ago: editedAgo(p.age),
      gone: p.path ? '' : 'Kiln does not know which file holds this page. Open it to publish its changes.',
      items: savedRows(p, saved, held), open: p.url ? () => { location.href = p.url; } : null, drop: () => askDropPage(p) });
  }
  return groups;
}

/** What "Publish all" would send: [{ key, at, path, copy, here }], this page first. */
function setEntries() {
  const entries = [];
  if (thisPageJoins()) {
    // What is on the page now, built in memory: never what storage was last able to hold.
    const rec = draftRecord(state.pending, new Map(), Date.now());
    if (rec) entries.push({ key: pendingStorageKey(), at: null, path: state.page.path, copy: pageRecord(rec, pageFacts(rec)), here: true });
  }
  for (const p of otherWaiting()) {
    if (!p.path) continue;
    const saved = readSaved(p.key);
    const path = copyPath(saved);
    // Values from storage are not trusted: an HTML value a restore would not put back is not published either.
    const { copy } = holdBack(saved, restorable);
    if (copy && path) entries.push({ key: p.key, at: p.at, path, copy, here: false });
  }
  return entries;
}

function setPagesMax() { return mode === 'editor' ? EDITOR_SET_PAGES_MAX : SET_FILES_MAX; }

function setButtonLabel() {
  const entries = setEntries();
  const paths = firstPages(entries, null);
  if (!paths.length) return '';
  if (mode === 'editor' && paths.length > EDITOR_SET_PAGES_MAX) return firstPagesLabel(EDITOR_SET_PAGES_MAX);
  const edits = entries.reduce((n, e) => n + (e.here ? changeCount() : Object.keys(e.copy.edits).length), 0);
  return setLabel({ edits, pages: paths.length });
}

function setLimitLine() {
  return mode === 'editor' && firstPages(setEntries(), null).length > EDITOR_SET_PAGES_MAX ? editorLimitText() : '';
}

function openWaitingSheet(said = null) {
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  if (!mayPublishSet()) return;
  openSetSheet({
    modal, note: keptNote,
    said: said && typeof said.text === 'string' ? said : null,
    groups: setGroups, label: setButtonLabel, limit: setLimitLine,
    // What "Publish all" would send, read again at the press: a change since the sheet was drawn redraws it first.
    seen: () => setSeen(setEntries()),
    only: () => hereHasAnything(),
    publishAll: (note, ui) => whileSending(() => runSet(note, ui)),
    onlyThis: (note) => publish({ note }),
  });
}

/**
 * "Publish all": the pages of the set as one commit (publish-set.js publishSet).
 * Resolves true when the sheet may close. `answers` are the conflicts answered
 * so far, `skip` paths left out (blocked), `max` the pages in this go.
 */
async function runSet(note, ui, answers = [], skip = [], max = setPagesMax()) {
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const entries = setEntries().filter(e => !skip.includes(e.path));
  const paths = firstPages(entries, max);
  const going = entries.filter(e => paths.includes(e.path));
  if (!going.length) { ui.stop('There is nothing here that can be published together.'); return false; }
  const here = going.find(e => e.here);
  const snapshot = here ? new Map([...state.pending].map(([k, v]) => [k, JSON.stringify(v)])) : null;
  // Pictures: this page's from memory, the others' from the browser's larger store (pending-files.js).
  const pictures = [], picFrom = new Map();
  if (here) for (const [path, base64] of state.pendingBinaries) pictures.push({ path, base64 });
  for (const e of going) {
    if (e.here) continue;
    let kept = [];
    try { kept = await keptFiles(e.key); } catch { kept = []; }
    for (const f of kept) { pictures.push(f); picFrom.set(e.key, [...(picFrom.get(e.key) || []), f.path]); }
  }
  const nameOf = (path) => (path === state.page?.path ? 'this page' : going.find(e => e.path === path)?.copy?.page?.title || path);
  let res;
  try {
    res = await publishSet({
      mayHold: (html, file, path) => path === state.page.path || restorable(html, file),   // what was typed here was cleaned as it was typed
      gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', copies: going.map(e => e.copy), pictures, answers, readList,
      maxFiles: setPagesMax(), onStep: (s) => ui.step(setStepText(s)),
      message: (plan) => setCommitMessage(noteMessage(note), plan.files.map(f => ({ path: f.path, keys: plan.published.find(p => p.path === f.path)?.keys || [] }))),
    });
  } catch (err) {
    console.error('[kiln] publish set', err);
    const f = readFailure(err);
    ui.stop(f && f.kind === 'trouble' ? publishTrouble(f, { edits: going.length, source: 0 }) : `${notDone('That was not published.', err)} Your edits are still waiting.`);
    return false;
  }
  picturesGone(res.left, going);
  if (res.conflicts.length) {
    ui.step(setConflictText(res.conflicts.length));
    const picks = [];
    for (const c of res.conflicts) {
      const page = c.path === state.page?.path ? null : nameOf(c.path);
      const a = await askWhich(modal, setTheirsOrMine({ part: readableName(c.key), page, theirs: c.attr ? c.theirs : plainText(c.theirs ?? ''), mine: c.attr ? c.mine : plainText(c.mine ?? '') }));
      if (a !== 'theirs' && a !== 'mine') { ui.stop(setConflictText(res.conflicts.length)); return false; }
      picks.push({ ...c, pick: a });
    }
    return runSet(note, ui, [...answers, ...picks], skip, max);
  }
  if (res.blocked.length) {
    const out = [...new Set(res.blocked.map(b => b.path).filter(p => paths.includes(p)))];
    ui.stop(blockedText(res.blocked, nameOf), out.length && out.length < paths.length
      ? { label: 'Publish the other pages', run: (n, u) => runSet(n, u, answers, [...skip, ...out], max) } : null);
    return false;
  }
  if (res.over) {
    // More files than the limit come from a shared part (the set's own pages never pass it): fewer pages
    // would be refused the same way. The way on is the pages without that part, and "Only this page" for it.
    if (res.over.what === 'files') {
      const withShared = sharedPagePaths(going);
      ui.stop(sharedOverText(res.over, mode === 'editor'), withShared.length && paths.some(p => !withShared.includes(p))
        ? { label: 'Publish the other pages', run: (n, u) => runSet(n, u, answers, [...skip, ...withShared], max) } : null);
      return false;
    }
    const fewer = Math.floor(paths.length / 2);   // of one page there is no smaller set
    ui.stop(overText(res.over, paths.length), fewer >= 1 ? { label: firstPagesLabel(fewer), run: (n, u) => runSet(n, u, answers, skip, fewer) } : null);
    return false;
  }
  await afterSet(res, going, snapshot, picFrom);
  return true;
}

/** Clear exactly what the set published, and nothing else; then say so. */
async function afterSet(res, going, snapshot, picFrom) {
  // What was published, and what was dropped: for theirs, or for a newer edit of the person's own to the same shared part.
  const clear = setClears(res);
  const sent = new Set(res.pictures.send.map(p => p.path));
  const told = {}, values = {};
  // Every saved copy of a page in the set, both when one file was kept under two keys.
  for (const e of going) {
    if (e.here) continue;
    // Only a part whose kept value is still the one sent: one edited again meanwhile (in another tab) stays waiting.
    const now = readSaved(e.key);
    const keys = sentKeys(now, e.copy, clear.get(e.path) || []);
    if (!keys.length) continue;
    const out = withoutKeys(now, keys);
    try {
      if (out) localStorage.setItem(e.key, JSON.stringify(out));
      else dropPage(localStorage, cfg.repo, e.at);
    } catch { /* storage blocked: the copy stays, and is offered again */ }
    told[e.key] = keys;
    values[e.key] = noticeValues(e.copy.edits, keys);
    const pics = (picFrom.get(e.key) || []).filter(p => sent.has(p));
    if (pics.length || !out) forgetFiles(e.key, out ? pics : null).catch(() => {});
  }
  const here = going.find(e => e.here);
  const hereKeys = here ? clear.get(here.path) : null;
  if (hereKeys) {
    told[here.key] = hereKeys;
    values[here.key] = noticeValues(here.copy?.edits, hereKeys);
    await afterSetHere(hereKeys, res, snapshot, sent);
  }
  tellOtherTabs(told, 'published', values);
  refreshPublishButton();
  setStatus(setDoneText({ pages: res.files.length, left: res.left }), res.left.length ? 'idle' : 'saved', { hold: 9000 });
}

/**
 * This page was in the set: it is left as a one-page publish leaves it (the
 * same steps publishNow takes after its commit): its published edits no
 * longer waiting, its baseline and file version brought up to date, the
 * "live" watch started. No ten-second Undo after a set, as for shared parts.
 */
async function afterSetHere(keys, res, snapshot, sent) {
  const dropped = new Set(res.dropped.filter(d => setDropped(d, res.left) && d.path === state.page.path).map(d => d.key));
  const done = [];
  for (const key of keys) {
    const snap = snapshot.get(key);
    if (!state.pending.has(key) || JSON.stringify(state.pending.get(key)) !== snap) continue;
    state.pending.delete(key);
    done.push(key);
    if (!dropped.has(key)) {
      try {
        const v = JSON.parse(snap);
        if (v.html !== undefined) state.undoBase.set(key, v.html);
        if (v.attrs) state.undoBaseAttrs.set(key, { ...(state.undoBaseAttrs.get(key) || {}), ...v.attrs });
      } catch {}
    }
    try {
      document.querySelectorAll('[data-cms="' + CSS.escape(key) + '"].kiln-modified, [data-cms-repeat="' + CSS.escape(key) + '"].kiln-modified')
        .forEach(el => el.classList.remove('kiln-modified'));
    } catch {}
  }
  for (const path of sent) state.pendingBinaries.delete(path);
  if (sent.size) clearImageCache();
  forgetEditHistory();
  const file = res.files.find(f => f.path === state.page.path);
  try { await loadPageSource(); }
  catch (err) {
    console.warn('[kiln] the page could not be read back after publishing', err);
    if (file) {
      state.page = { ...state.page, text: file.text, sha: null };
      state.fields = indexHtml(file.text);
      state.baseline = readValues(file.text);
    }
  }
  // "Keep theirs", or a newer edit to the same shared part made on another page: the page shows the words its file holds now.
  for (const key of dropped) applyKeyDom(key, state.baseline?.[key]);
  // Named for the set, and quiet while the done line is read (set-sheet.js setGoingLine, SET_DONE_STAYS).
  if (res.commit && file) watchDeploy(res.commit.sha, file.text, setDeployName(res.files.length), { going: setGoingLine(res.files.length), stays: SET_DONE_STAYS });
  if (done.length) retireResumedDraft(done.filter(k => !dropped.has(k)));
}

/** Another tab published or dropped what this tab still shows as waiting for this page. */
function onOtherTabStorage(e) {
  if (e.storageArea !== localStorage || e.key !== setDoneKey() || !e.newValue) return;
  let said = null;
  try { said = JSON.parse(e.newValue); } catch { return; }
  const listed = said && said.pages && typeof said.pages === 'object' && Object.hasOwn(said.pages, pendingStorageKey()) ? said.pages[pendingStorageKey()] : null;
  // Only a part whose value here (with the words in a box still open) is the one that went: words typed since stay waiting.
  const keys = otherTabClears(said, pendingStorageKey(), withOpenBox(state.pending)).filter(k => state.pending.has(k));
  const kept = Array.isArray(listed) && listed.some(k => typeof k === 'string' && state.pending.has(k) && !keys.includes(k));
  // The other tab took the parts kept here out of the saved copy: refreshPublishButton writes it again with the words they hold here.
  if (!keys.length) { refreshPublishButton(); return; }
  for (const key of keys) {
    state.pending.delete(key);
    try {
      document.querySelectorAll('[data-cms="' + CSS.escape(key) + '"].kiln-modified, [data-cms-repeat="' + CSS.escape(key) + '"].kiln-modified')
        .forEach(el => el.classList.remove('kiln-modified'));
    } catch {}
  }
  if (kept) savePendingToStorage();
  forgetEditHistory();
  loadPageSource()
    .then(() => { for (const key of keys) applyKeyDom(key, state.baseline?.[key]); })
    .catch(() => { /* the page is read again at the next publish */ })
    .finally(() => {
      refreshPublishButton();
      setStatus(said.how === 'dropped' ? OTHER_TAB_TEXT.dropped : OTHER_TAB_TEXT.published, 'idle', { hold: 9000 });
    });
}
// The mark is kept on the function, not in a module variable: this runs during boot, above where a variable would be set.
function hearOtherTabs() {
  if (hearOtherTabs.on || cfg.sandbox) return;
  hearOtherTabs.on = true;
  window.addEventListener('storage', onOtherTabStorage);
}

/** The line under "What changed?", for stopped(): the saved copy holds it, and it is back in its box afterwards. */
function noteTyped(text) {
  const words = String(text || '').trim();
  return words ? { name: TYPED.note, text: words, keep: { where: 'note' } } : null;
}

/** A suggest-only editor pressed "Send for review" in the sheet. */
async function sendSuggestionFromSheet(note) {
  if (state.pendingBinaries.size || state.pendingStructural.length) {
    setStatus('Suggestions carry text edits only. Undo new pictures and added sections first.', 'error');
    return;
  }
  setStatus('Sending your suggestion…', 'saving');
  try {
    const r = await sendSuggestion(note, (text) => setStatus(text, 'saving'));
    keptNote = '';
    setStatus(r.previewSkipped ? 'Sent for review. The preview was skipped.' : 'Sent for review. Nothing is live until an owner approves it.', 'saved');
  } catch (err) {
    console.error('[kiln] suggest', err);
    keptNote = note || '';   // back in its box when the sheet is opened again
    say(err, 'sent', `${notDone('That was not sent.', err)} Your edits are still here.`, noteTyped(note));
  }
}

/**
 * Commit the queued files (pictures, documents) that something about to be
 * published names, in one commit. An upload whose edit was undone or dropped
 * is named by nothing: committing it would put a file on the live site that
 * no page uses, so it is left out (and forgotten). `haystack` is every value
 * about to be committed, as one string.
 */
async function commitStagedFiles(haystack, { prune = true } = {}) {
  const named = (path) => { const base = path.split('/').pop(); return !!base && haystack.includes(base); };
  // A file that was put aside and is named after all goes with the rest: a page never names a file that was not saved.
  for (const [path, base64] of putAside) if (!state.pendingBinaries.has(path) && named(path)) { state.pendingBinaries.set(path, base64); putAside.delete(path); }
  if (!state.pendingBinaries.size) return;
  // A publish of everything: what nothing names is dropped. A publish of a
  // few fields (Page settings) commits what they name and leaves the rest queued.
  if (prune) {
    for (const path of [...state.pendingBinaries.keys()]) {
      if (named(path)) continue;
      const base = path.split('/').pop();
      state.pendingBinaries.delete(path);
      try {
        document.querySelectorAll('img[data-kiln-src]').forEach(img => {
          if ((img.getAttribute('data-kiln-src') || '').split('/').pop() === base) img.removeAttribute('data-kiln-src');
        });
      } catch {}
    }
  }
  const files = [...state.pendingBinaries].filter(([path]) => named(path)).map(([path, base64]) => ({ path, base64 }));
  if (!files.length) return;
  await commitFiles(state.gh, cfg.repo, cfg.branch || 'main', files,
    `Upload ${files.length} file${files.length > 1 ? 's' : ''} (via Kiln)`);
  // Retire only the paths we sent; a file queued during the commit survives.
  for (const { path } of files) state.pendingBinaries.delete(path);
  clearImageCache();   // "From this site" should list what was just added
}

/** Every content-file value about to be published, as one string (what names a queued file). */
function sourceHaystack() {
  return [...state.pendingSource.values()].map(v => String(v.value ?? '')).join('\n');
}

async function publish(opts = {}) {
  return whileSending(() => publishNow(opts));
}

/** The publish itself. publish() above counts it as being sent. */
async function publishNow(opts = {}) {
  // Still typing in a field? That text is part of what the person is publishing:
  // stage it first (the click-away that normally does this runs after us).
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  if (sourceActive) commitSourceEdit();
  restoreWaiting();   // a restore one of whose parts was taken out again is not published as one
  if (!state.pending.size && !state.pendingBinaries.size && !state.pendingStructural.length
    && !state.pendingSource.size && !state.restoring) return;
  // The note from the publish sheet, already cleaned to one line of plain text.
  // Empty: every commit keeps the message it has always had.
  const noteMsg = noteMessage(opts.note);
  if (cfg.sandbox) return publishSandbox(noteMsg, opts.note);
  keptNote = '';   // kept again below if this publish is stopped
  // An invited editor's first publish ends the first-session guide: note what
  // changed now, while the edits are still staged.
  const told = guideWaiting() ? describePublish() : null;
  // Suggest-mode editors don't publish — their Publish proposes. (The worker's
  // proxy guard enforces this server-side; the reroute here is the good UX.)
  // A suggestion cannot carry an edit to a content file yet, so those fields
  // are read-only for a suggest-only editor from the start (lockReason). One
  // that is staged all the same (a draft from before) gets the worker's 403,
  // which publishSource tells in a sentence.
  if (isSuggestMode()) {
    if (state.pendingSource.size) await publishSource(opts.note);
    if (state.pending.size) return opts.note !== undefined ? sendSuggestionFromSheet(opts.note) : suggestChanges();
    return;
  }
  // Only source-file edits staged: skip the HTML flow entirely — there may not
  // even BE a committed page file to edit (§13), and its journal/status tail
  // must not claim "Published" for commits whose build hasn't run (§11).
  if (!state.pending.size && !state.pendingBinaries.size && !state.pendingStructural.length && !state.restoring) {
    return publishSource(opts.note);
  }
  // Content-file edits and the pictures they name: the pictures first, in
  // one commit, so that no content file names a picture that is not there yet.
  if (!state.pending.size && !state.pendingStructural.length && !state.restoring) {
    setStatus('Publishing: adding the pictures…', 'saving');
    disablePublish(true);
    try {
      await commitStagedFiles(sourceHaystack());
    } catch (err) {
      console.error('[kiln] publish pictures', err);
      return publishFailed(err, opts);
    }
    return publishSource(opts.note);
  }

  // Edits inside a data-cms-partial (e.g. a shared footer or header) fan out to
  // every page; everything else commits to the current page only.
  const partialKeys = new Set();
  for (const key of state.pending.keys()) {
    let el = null;
    const at = CSS.escape(key);
    try { el = document.querySelector(`[data-cms="${at}"], [data-cms-repeat="${at}"]`); } catch { el = null; }
    if (el && el.closest('[data-cms-partial]')) partialKeys.add(key);
  }
  const localEdits = [], partialEdits = [];
  for (const [key, v] of state.pending) {
    const bucket = partialKeys.has(key) ? partialEdits : localEdits;
    if (v.html !== undefined) bucket.push({ key, html: v.html });
    for (const [attr, value] of Object.entries(v.attrs || {})) bucket.push({ key, attr, value });
  }

  // Snapshot EXACTLY what we're committing. Publishing is async (GitHub round-trip),
  // and the editor stays live the whole time — the user can keep editing. So instead
  // of a blanket state.pending.clear() at the end (which would silently drop any edit
  // made mid-publish), we only retire the keys we actually sent, and only if they
  // haven't changed since. A re-edit of the same key, or a brand-new key, survives.
  const publishedSnapshot = new Map();
  for (const [key, v] of state.pending) publishedSnapshot.set(key, JSON.stringify(v));

  // Same-field conflict gate: if someone ELSE published a change to a field
  // we're about to write since we loaded the page, ask before overwriting.
  // (Different-field edits merge automatically — editFile re-applies our edits
  // by key against the fresh source.)
  const looked = localEdits.length || partialEdits.length ? await confirmOverwrites([...localEdits, ...partialEdits]) : {};
  if (!looked) return;

  // Each list is written from the file's own text. One that cannot be, without
  // losing something its owner did not change, stops the publish here: it is
  // said, and nothing is sent.
  const lists = listsWaiting();
  // A whole-page restore that was kept (restore-page.js): this publish writes
  // that version's own text, with the edits waiting put on top. After a reload
  // only its mark was kept, and the text is read again here.
  const restoring = state.restoring;
  if (restoring && typeof restoring.text !== 'string') {
    try { restoring.text = await histFile(restoring.sha); }
    catch (err) { setStatus(stopped(err) || notDone(RESTORE_NOT_READ, err), 'error'); return; }
  }
  const startText = restoring ? restoring.text : state.page.text;
  try { if (startText) editsForFile(startText, [...localEdits, ...partialEdits], lists); }
  catch (err) {
    if (err instanceof ListLoss) { setStatus(LIST_NOT_WHOLE(readableName(err.key)), 'error'); return; }
    console.warn('[kiln] the lists could not be read before publishing', err);
  }

  // The forms made or changed in this visit are kept by the service now, just before the page that carries them.
  // If the page is then not published after all, each of them goes back to what the page carries (unsettleForms).
  if (state.formsRollback) await state.formsRollback;   // a publish that failed is still putting its forms back: this one starts from what that leaves
  let formsKept = [];
  if (state.pendingStructural.some(o => o.form)) {
    setStatus('Publishing: saving the form…', 'saving');
    formsKept = await settleForms();
    if (!formsKept) return;
  }
  setStatus(ownerWords('Publishing: saving to GitHub…', state.kept), 'saving');
  disablePublish(true);
  // Once the page's commit is made, nothing that stops afterwards is a failed
  // publish, and nothing may say "not published" (went-live.js).
  let committed = null, sharedDone = !partialEdits.length;
  try {
    // Prune orphaned uploads before committing. A swap that queued an upload and
    // was then undone leaves the binary in pendingBinaries with no edit referencing
    // it — committing it would push a public, unreferenced file to the live site,
    // and its stale data-kiln-src marker would make watchDeploy point a live <img>
    // at that (now-absent) path. Keep only binaries whose filename actually appears
    // in a value we're about to commit.
    // Commit any queued binaries (images/docs) FIRST, in one commit, so the files
    // exist before the page that references them goes live. Deferring them to here
    // is what makes "nothing is live until Publish" true (Discard = no orphans).
    await commitStagedFiles([
      ...localEdits.map(e => e.html ?? e.value ?? ''),
      ...partialEdits.map(e => e.html ?? e.value ?? ''),
      ...state.pendingStructural.map(s => s.html || ''),
      sourceHaystack(),
    ].join('\n'));
    let result = null;
    // What Undo needs: the page file exactly as it was when this commit was made.
    let textBefore = null;
    const hadSource = state.pendingSource.size > 0;
    // A restore is named as one; the line typed in the publish sheet names either kind.
    const pageMessage = restoring ? (noteMsg || restoreMessage(state.page.path, restoring))
      : (noteMsg || editCommitMessage(state.page.path, localEdits.map(e => e.key)));
    const record = publishRecord({ path: state.page.path, branch: cfg.branch || 'main', message: pageMessage });
    // Track which keys actually made it into the commit vs. were skipped (e.g. a
    // key another editor un-annotated between load and publish). The final callback
    // run wins (editFile re-runs it on a sha-conflict retry).
    let appliedKeys = new Set(), skippedKeys = new Set();
    // Freeze the structural ops we're sending so a mid-publish addition can't get
    // applied to this commit (it would then be double-applied on the next Publish).
    // A form added while "saving the form…" was on screen has not been kept (it still carries `form`): it is no part
    // of this commit, and it goes on waiting for the next Publish.
    const structuralOps = state.pendingStructural.filter(o => !o.form);
    if (localEdits.length || structuralOps.length || restoring) {
      const structDesc = structuralOps.map(s => s.op === 'annotate' ? `+${s.key}`
        : s.op === 'frame' ? `${s.to ? '' : '-'}${s.kind}`
        : s.op === 'remove' || s.op === 'removeSection' || s.op === 'removeForm' ? `-${s.key}`
        : `+${s.key || 'section'}`);
      result = await editFile(
        state.gh, cfg.repo, state.page.path, cfg.branch || 'main',
        (text) => {
          // Asked again of the very text this is written over: somebody may have published since the look above.
          if (localEdits.length && changedSinceLook({ keys: [...new Set(localEdits.map(comparedAs))], seen: looked.values, now: withAttrs(readValues(text), text, localEdits),
            sameFile: text === state.page.text, baseline: withAttrs(state.baseline || {}, state.page.text, localEdits), prior: priorHere() }).length) throw Object.assign(said(CHANGED_JUST_NOW), { lookAgain: true });
          textBefore = text;
          // Structural changes (make/unmake editable) first, so field edits can
          // reference newly-annotated keys; then splice the field edits.
          // A restore starts from the old version's text, without the removals it staged itself.
          const start = restoreStart(text, structuralOps, restoring);
          const t = applyStructural(start.text, start.ops, true);
          // The old form went from the file since it was pressed: its new form has no place there, and is not published as if it had.
          if (start.ops.some(o => o.op === 'swapForm' && !pageHasForm(t, o.formId))) throw said('The old form that yours takes the place of is not in the page’s file any more, so please load the page again and add the form from there');
          const { html, applied, skipped } = applyEdits(t, editsForFile(t, localEdits, lists));
          appliedKeys = new Set(applied);
          skippedKeys = new Set(skipped.map(s => s.key));
          for (const s of skipped) console.warn('[kiln] skipped:', s);
          return keepNotice(text, html);   // the notice on every page is as it is now, whatever is published or restored
        },
        restoring ? pageMessage : (noteMsg || editCommitMessage(state.page.path, [...localEdits.map(e => e.key), ...structDesc]))
      );
      // Drop only the structural ops we sent (they're appended, so the sent ones are
      // at the front); anything added mid-publish stays queued for the next Publish.
      for (const o of structuralOps) { const i = state.pendingStructural.indexOf(o); if (i !== -1) state.pendingStructural.splice(i, 1); }
      record.structural = structuralOps;
      // The commit is on record before anything else is asked of the service. The forms this page no longer carries
      // stop taking entries only now that it is published, and only when its file really lost them (formsOff).
      if (result && !result.unchanged) committed = result;
      if (committed) await formsOff(structuralOps, committed.text);
      // The restore is made, or the file already read that way: it stops waiting.
      if (restoring) {
        if (state.restoring === restoring) state.restoring = null;
        if (result && !result.unchanged) record.restoring = restoring;
      }
    }
    if (partialEdits.length) await publishPartials(partialEdits, noteMsg, lists);
    sharedDone = true;
    // Retire only the keys we published and that are unchanged since the snapshot.
    // Anything the user edited (or added) during the commit stays pending and keeps
    // its "modified" marker, so the next Publish picks it up.
    for (const [key, snap] of publishedSnapshot) {
      // A field key whose every edit was skipped never reached the commit (it
      // vanished from source, e.g. another editor un-annotated it). Keep it pending
      // and modified rather than silently discarding the user's work.
      if (skippedKeys.has(key) && !appliedKeys.has(key)) continue;
      if (state.pending.has(key) && JSON.stringify(state.pending.get(key)) === snap) {
        state.pending.delete(key);
        if (!partialKeys.has(key)) {
          record.entries.set(key, snap);
          record.prevBase.set(key, state.undoBase.get(key));
          record.prevBaseAttrs.set(key, state.undoBaseAttrs.get(key));
        }
        // The published value is the new "unedited" state for session undo.
        try {
          const v = JSON.parse(snap);
          if (v.html !== undefined) state.undoBase.set(key, v.html);
          if (v.attrs) state.undoBaseAttrs.set(key, { ...(state.undoBaseAttrs.get(key) || {}), ...v.attrs });
        } catch {}
        try {
          document.querySelectorAll('[data-cms="' + CSS.escape(key) + '"].kiln-modified, [data-cms-repeat="' + CSS.escape(key) + '"].kiln-modified')
            .forEach(el => el.classList.remove('kiln-modified'));
        } catch {}
      }
    }
    // Undo/redo operate on STAGED changes. Once published, those entries would
    // desync the page from the now-live site (⌘Z would revert the DOM but stage
    // nothing), so retire the history at the publish boundary.
    forgetEditHistory();
    try { await loadPageSource(); }
    catch (err) {
      // The file could not be read back (the service was busy, the line dropped).
      // The commit is made all the same. The editor goes on with the text it
      // wrote, and the next publish reads the file afresh as every publish does.
      console.warn('[kiln] the page could not be read back after publishing', err);
      if (!committed) throw err;
      state.page = { ...state.page, text: committed.text, sha: null };
      state.fields = indexHtml(committed.text);
      state.baseline = readValues(committed.text);
    }
    refreshPublishButton();
    // Don't let a fully-skipped edit report success silently — tell the user it's
    // still pending because the section it targeted is gone from the page.
    const keptSkipped = [...skippedKeys].filter(k => !appliedKeys.has(k) && state.pending.has(k));
    if (keptSkipped.length) {
      setStatus(`${keptSkipped.length} edit${keptSkipped.length > 1 ? 's' : ''} couldn't be applied: that section no longer exists on the page. Still pending.`, 'error');
      return;
    }
    // Nothing was committed for the page, though a form was kept for it. A form the file no longer holds has no
    // page: the service's copy goes back to what it was. A form the file holds as it is (only its name or its
    // thank-you changed, which are not in the page) is saved, and is called that.
    const keptForms = result?.unchanged ? formsKept.filter(o => o.kept) : [];
    const noPage = keptForms.filter(o => !pageHasForm(textBefore || '', o.formId));
    const stuck = noPage.length ? await unsettleForms(noPage) : 0;
    if (result && result.unchanged && !partialEdits.length && !state.pendingSource.size) {
      if (restoring) setStatus('The page already matches that version.', 'idle');
      else if (noPage.length) setStatus(`Nothing changed: this page no longer has that form.${stuck ? FORM_STILL_KEPT : ''}`, stuck ? 'error' : 'idle');
      else if (keptForms.length) setStatus('The form is saved.', 'saved');
      else setStatus('Nothing changed', 'idle');
      return;
    }
    // A page restored from History can bring back a form that is switched off, or an older copy of a form: said at once.
    if (committed) sayFormsOff(committed.text, textBefore).then((said) => { if (!said) sayFormsBehind(); });
    // One page file, one commit: that can be taken back. Shared content (many
    // files) and source files go through History instead.
    const canUndo = result && !result.unchanged && result.commit?.sha && textBefore !== null && !partialEdits.length && !hadSource;
    state.lastRecord = canUndo ? { ...record, before: textBefore, after: result.text, sha: result.commit.sha } : null;   // for a build that fails later, too
    if (canUndo) offerUndo(state.lastRecord);
    else if (record.restoring) setStatus(pageRestoredLine(record.restoring), 'saved', { hold: 9000 });
    if (told && result && !result.unchanged) guidePublished(told);
    watchDeploy(result?.commit?.sha, result?.text, record.restoring ? RESTORE_DEPLOY_NAME : undefined);
    // A draft that was resumed is used up when the parts it brought back were the ones just published (resumed-draft.js).
    if (result && !result.unchanged) retireResumedDraft([...appliedKeys]);
    // A mixed publish (page edits + source-file edits from the same screen):
    // commit the source half now, sequentially, with its own §11 states.
    if (state.pendingSource.size) await publishSource(opts.note);
  } catch (err) {
    console.error('[kiln] publish', err);
    // The forms kept for this publish go back to what the page carries: all at once, and while the failure is already
    // said (the line below), so nobody waits on them in silence. The next Publish waits for them (state.formsRollback).
    if (!committed) state.formsRollback = unsettleForms(formsKept).then((n) => { state.formsRollback = null; if (n) setStatus(`Not published.${FORM_STILL_KEPT} Press Publish again to put it on the page.`, 'error'); });
    if (!committed) { publishFailed(err, opts); return; }
    // The page's commit was made before this stopped. What is said is what is true of it.
    refreshPublishButton();
    if (!sharedDone) { setStatus(SHARED_NOT_PUBLISHED, 'error'); return; }
    setStatus(PUBLISHED_NOT_WATCHED, 'saved');
  }
}

/** A publish that stopped: what is said, and the edits kept for another try. */
function publishFailed(err, opts = {}) {
  keptNote = opts.note || '';   // the line typed under "What changed?" is back in its box when the sheet is opened again
  // A list that could not be written without loss: nothing was sent, and that is what is said.
  if (err instanceof ListLoss) { refreshPublishButton(); setStatus(LIST_NOT_WHOLE(readableName(err.key)), 'error'); return; }
  // A file the worker would not take (type, size, or contents that don't match
  // its name) comes back with a plain sentence — show it, with the file's name.
  const why = fileRefusalText(err.data);
  const which = why && err.data.path ? ` (${String(err.data.path).split('/').pop()})` : '';
  // Re-enable Publish so the user can retry. disablePublish(false) would keep
  // the button disabled when only binaries/structural ops are pending (its
  // check is `!state.pending.size`); refreshPublishButton counts those too.
  // It also saves the edits in this browser, before anything is said about them.
  refreshPublishButton();
  // The sign-in has ended (401), or it does not allow this change (403):
  // the edits stay as they are, and the person is told where they stand.
  // Trouble on the way (no answer, a 5xx, a 429) is neither: it says so, and to try again.
  const f = why ? null : readFailure(err);
  if (f && (f.kind === 'ended' || f.kind === 'refused')) stoppedDialog(f, true, noteTyped(opts.note));
  else if (f && f.kind === 'trouble') setStatus(publishTrouble(f, { edits: state.pending.size, source: state.pendingSource.size }), 'error');
  else setStatus(why ? why + which : `${notDone('That was not published.', err)} Your ${state.pending.size + state.pendingSource.size === 1 ? 'edit is' : 'edits are'} still here.`, 'error');
}

// ─── "Published. Undo": ten seconds to take a publish back ───────────────────

let undoOffer = null;   // { timer, held } while the offer is on screen

/** Show "Published." with an Undo button for ten seconds. Other status lines wait their turn. */
function offerUndo(rec) {
  endUndoOffer(false);
  undoOffer = { held: null, timer: setTimeout(() => endUndoOffer(true), 10000) };
  setStatus(rec.sandbox ? 'Published to your private demo.' : rec.restoring ? pageRestoredLine(rec.restoring) : 'Published.', 'saved', {
    offer: true, sticky: true,
    action: { label: 'Undo', title: 'Take this publish back', run: () => (rec.sandbox ? undoSandboxPublish(rec) : undoPublish(rec)) },
  });
}

function endUndoOffer(showHeld) {
  if (!undoOffer) return;
  const { held, timer } = undoOffer;
  clearTimeout(timer);
  undoOffer = null;
  if (!showHeld) return;
  if (held) setStatus(...held);
  else { const el = document.getElementById('kiln-status'); if (el) el.hidden = true; }
}

/** After an undo: the edits are staged again and marked as such. */
function restageRecord(rec) {
  const back = restage(rec, { pending: state.pending, undoBase: state.undoBase, undoBaseAttrs: state.undoBaseAttrs, structural: state.pendingStructural });
  for (const key of back) elementForKey(key)?.classList.add('kiln-modified');
  // A restore whose publish was taken back waits again as a restore.
  if (rec.restoring && !state.restoring) state.restoring = rec.restoring;
  refreshPublishButton();
  return back.length + rec.structural.length;
}

const editsWaiting = (n) => (n === 1 ? 'your edit is here again, not published' : `your ${n} edits are here again, not published`);

/** Take a publish back. Answers whether it was. `reached: false`: the site's host never put it on the site. */
async function undoPublish(rec, { reached = true } = {}) {
  endUndoOffer(false);
  setStatus('Undoing that publish…', 'saving');
  try {
    const r = await whileSending(() => revertPublish({ gh: state.gh, repo: cfg.repo, branch: rec.branch, path: rec.path, before: rec.before, after: rec.after, message: rec.message }));
    if (!r.ok) { undoBlocked(reached); return false; }
    // Stop waiting for the undone commit to appear on the site.
    journalSave(journalAll().filter(e => e.sha !== rec.sha));
    const n = restageRecord(rec);
    const formNote = await formsBack(rec.structural);   // Kiln's copy of a form goes back with its page
    await loadPageSource();
    setStatus(rec.restoring ? RESTORE_UNDONE : `Undone. The site is back as it was, and ${editsWaiting(n)}.${formNote}`, 'saved');
    guideUndone(n);   // a first-session card still on screen stops saying it is published
    return true;
  } catch (err) {
    console.error('[kiln] undo publish', err);
    say(err, 'undone', 'Undo did not go through, so nothing changed. History can take the page back.');
    return false;
  }
}

/** Someone else published to this page after us: undoing would take their work with it. */
function undoBlocked(reached = true) {
  const el = document.getElementById('kiln-status');
  if (el) el.hidden = true;
  const canHistory = hasFeature('history') && !!document.getElementById('kiln-history');
  const m = modal(`
    <h3>Someone else has published since</h3>
    <p class="kiln-dim">This page was published again after your change, so Undo would remove their work too. Nothing was changed${reached ? ', and your publish is still live' : ''}.</p>
    <p class="kiln-dim">${canHistory ? 'History can put back just the parts you changed.' : 'Ask the site owner to put it back from History.'}</p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Close</button>
      ${canHistory ? '<button class="kiln-btn-publish" id="kiln-undo-history">Open History</button>' : ''}
    </div>`);
  const go = m.querySelector('#kiln-undo-history');
  if (go) go.onclick = () => { m.remove(); historyPanel(); };
}

function undoSandboxPublish(rec) {
  endUndoOffer(false);
  const s = sandboxStore();
  s.pages = s.pages || {};
  if (rec.prevPage) s.pages[sandboxPath()] = rec.prevPage; else delete s.pages[sandboxPath()];
  if (rec.historyId && s.history?.[sandboxPath()]) s.history[sandboxPath()] = s.history[sandboxPath()].filter(e => e.id !== rec.historyId);
  sandboxSave(s);
  for (const [ref, v] of rec.source || []) {
    state.sourceBase.set(ref, v.base);
    if (!state.pendingSource.has(ref)) state.pendingSource.set(ref, v.entry);
    syncSourceDom(ref);
  }
  const n = restageRecord(rec) + (rec.source?.length || 0);
  setStatus(`Undone: ${editsWaiting(n)}.`, 'saved');
  guideUndone(n);   // the demo's last card stops saying a commit happened
  noteSandboxLists();
}

/**
 * Checks the repo for changes other people made to the SAME fields we're
 * writing; if found, offers Reload & review (pending edits survive reload via
 * localStorage) or Publish anyway. Returns false to stop, or { values }: what
 * the file held when it was looked at, which the write is held to (before.js
 * changedSinceLook). Without `values` the look could not be made, and the
 * write compares with what this page was loaded with.
 */
async function confirmOverwrites(localEdits) {
  try {
    const fresh = await getFile(state.gh, cfg.repo, state.page.path, cfg.branch || 'main');
    // Compared with what each edit was made against: this page's reading of the file, or, for an edit
    // put back after a reload, what it rested on then (before.js). Nothing changed under us: no question.
    let freshVals = null;
    const values = () => (freshVals = freshVals || withAttrs(readValues(fresh.text), fresh.text, localEdits));
    const conflicted = changedUnder({ keys: [...new Set(localEdits.map(comparedAs))], freshSha: fresh.sha, freshValues: values,
      pageSha: state.page.sha, baseline: withAttrs(state.baseline || {}, state.page.text, localEdits), prior: priorHere() });
    if (!conflicted.length) return { values: values() };   // their edits touch other fields — clean merge
    return await new Promise((resolve) => {
      const m = modal(`
        <h3>Someone else changed this page</h3>
        <p class="kiln-dim">While you were editing, another editor published changes to
        <strong>${[...new Set(conflicted.map(partNamed))].map(k => escapeHtml(readableName(k))).join(', ')}</strong>, the same content you're about to publish.
        Publishing now replaces their version with yours.</p>
        <div class="kiln-modal-actions">
          <button class="kiln-btn-ghost" id="kiln-conf-reload">Reload &amp; review (keeps your edits)</button>
          <button class="kiln-btn-publish" id="kiln-conf-mine">Publish mine anyway</button>
        </div>`, { onClose: () => resolve(false) });   // put away, with Esc or ✕ or beside it: nothing is published
      // Looking again: what the file holds now is what these edits rest on, so the question does not come back after the reload.
      m.querySelector('#kiln-conf-reload').onclick = () => {
        state.before = reviewed(priorHere(), { path: state.page.path, sha: fresh.sha, keys: conflicted, values: values() });
        savePendingToStorage(); location.reload();
      };
      m.querySelector('#kiln-conf-mine').onclick = () => { resolve({ values: values() }); m._kilnClose(); };
    });
  } catch { return {}; /* the look could not be made: the write does the comparing */ }
}

/** Apply shared-partial edits to every page that carries those keys, in one commit, made on the very files that were read (commitFresh). */
async function publishPartials(edits, noteMsg = '', lists = new Map()) {
  // As many pages as one change of the site holds at a time (menu-save.js); an edit that is there already is no edit, so a second press goes on where the first one stopped.
  const slow = patient(state.gh, { onWait: () => setStatus(WAITS, 'saving') }), done = new Set();
  for (let more = true; more; ) {
    let pages = [];
    ({ more } = await commitFresh(slow, cfg.repo, cfg.branch || 'main', async ({ list, read }) => {
      const tree = await list(), files = [];
      pages = menuPages(tree, done);
      for (const path of pages) {
        const file = await read(path, tree.tree.find(t => t.path === path).sha), { html, applied } = applyEdits(file.text, editsForFile(file.text, edits, lists));
        if (applied.length && html !== file.text) files.push({ path, text: (file.bom ? '\ufeff' : '') + html });
      }
      return { files, more: menuPages(tree, new Set([...done, ...pages])).length > 0, message: noteMsg || `Update shared content on ${files.length} page${files.length > 1 ? 's' : ''} (via Kiln)` };
    }));
    for (const p of pages) done.add(p);
  }
}

// ─── Source mode: [data-kiln-source] fields (SOURCE-MODE-SPEC §4.3–§13) ──────
// A generated page names each editable value's backing FILE + pointer in one
// attribute; edits are grouped by file and committed through the worker's
// /source/commit, then the build is watched (§11/§12). Feature-detected: a page
// without the attribute runs none of this (§13).

let sourceActive = null;   // { el, surface, ref, parsed, originalText } — the source field being edited

/** A field's name for the person editing ("Title · Spring fair"). */
function sourceName(ref) {
  return sourceLabel(state.sourceFields?.get(ref)?.parsed || parseSourceRef(ref)) || String(ref);
}

/** The hover hint: the name, and for the owner the file and field it is stored in. */
function sourceHint(parsed) {
  return mode === 'admin' ? `Edit: ${sourceLabel(parsed)} (${friendlyRef(parsed)})` : `Edit: ${sourceLabel(parsed)}`;
}

/** Where a field's words are read and written. An entry's plain text lives in its one paragraph. */
function sourceSurface(el, parsed) {
  return isBody(parsed) ? (plainBody(el) || el) : el;
}

async function initSourceFields() {
  if (drawnByReact(cfg)) return initReactFields();
  const els = [...document.querySelectorAll(`[${SOURCE_ATTR}]`)].filter(el => !isKilnChrome(el));
  if (!els.length) return;   // §13: not one new code path on pages without provenance
  const scan = scanSourceRefs(els.map(el => ({
    ref: el.getAttribute(SOURCE_ATTR), cms: el.hasAttribute('data-cms'),
  })));
  for (const i of scan.dual) {
    console.warn('[kiln] element carries both data-cms and data-kiln-source, so source wins:', els[i]);
  }
  state.sourceFields = new Map();
  for (const f of scan.fields) {
    const own = f.indexes.map(i => els[i]);
    // What each place showed when the page loaded. One value can be written
    // two ways on a page (a date, say), and each place gets its own words back.
    // A link whose address is the field shows the address in its href, not in its words.
    const shown = own.map(el => (isAddressLink(el, f.parsed) ? el.getAttribute('href') ?? '' : sourceSurface(el, f.parsed).textContent));
    state.sourceFields.set(f.ref, { parsed: f.parsed, els: own, shown, boot: shown[0] });
    if (!state.sourceBase.has(f.ref)) state.sourceBase.set(f.ref, shown[0]);
  }
  // A picture's description and a link's address are fields of their own,
  // named beside the picture or link (kilnSource's alt and href).
  const companions = registerSourceCompanions();
  // Review-mode seats never see edit affordances (matches decorateFields).
  if (mode === 'editor' && state.scope?.mode === 'review') return;
  for (const m of scan.malformed) {
    // §8.1: malformed provenance → field not editable, ONE console warn with the element.
    console.warn(`[kiln] malformed ${SOURCE_ATTR}, so the field is not editable:`, els[m.indexes[0]].outerHTML);
    for (const i of m.indexes) lockSourceField(els[i], lockReason({ parsed: null }));
  }
  // Capability handshake (§13), once per boot. The sandbox stages locally.
  if (!cfg.sandbox) state.sourceCaps = await fetchSourceCaps();
  let open = 0;
  let firstWhy = '';
  // Formatted text (an entry's text, a Markdown field) is edited with the
  // toolbar when the worker takes Markdown back and the file can be read.
  const rich = !!state.sourceCaps?.markdown && !!state.gh && !cfg.sandbox;
  // Pictures and link addresses, where the worker checks them and the file can be read.
  const media = !!state.sourceCaps?.media && !!state.gh && !cfg.sandbox;
  sourceMedia = media;
  // The site's schema, when it publishes one, so that a value the build
  // would turn away is named before it is kept. Read once, in the background.
  if (!cfg.sandbox && [...state.sourceFields.values()].some(f => f.parsed.collection)) loadSiteSchema();
  for (const [ref, f] of state.sourceFields) {
    for (const el of f.els) {
      // Read-only is decided here, before anyone types: the worker would turn
      // each of these away at Publish, or take words that are not the value.
      const why = lockReason({ parsed: f.parsed, tag: el.tagName, caps: state.sourceCaps, paths: state.scope?.paths, adapter: cfg.adapter || 'astro', plain: !!plainBody(el) || (!isBody(f.parsed) && !el.children.length),
        seat: sourceSeat(), rich, media });
      if (why) { lockSourceField(el, why); firstWhy = firstWhy || why; }
      else if (el.tagName === 'IMG') { decorateSourcePicture(el, ref, f.parsed); open++; }
      else if (rich && isMarkdownField(f.parsed)) { decorateRichSource(el, ref, f.parsed); open++; }
      else { decorateSourceField(el, ref, f.parsed); open++; }
    }
  }
  // A picture whose only field is its description, and a link whose address
  // is a field while its words are not.
  for (const c of companions) {
    if (c.el.hasAttribute(SOURCE_ATTR)) continue;   // handled with its own field above
    const why = lockReason({ parsed: c.parsed, caps: state.sourceCaps, paths: state.scope?.paths, adapter: cfg.adapter || 'astro',
      seat: sourceSeat(), media }) || (media ? null : 'This comes from the site’s content and can’t be changed here yet. Ask the site’s owner.');
    if (why) continue;   // the page as it is: nothing to say about a part nobody offered
    if (c.attr === 'alt') { decorateSourcePicture(c.el, null, null); open++; }
    else { decorateSourceField(c.el, c.ref, { ...c.parsed, type: 'url' }); open++; }
  }
  // Entries: their own controls, where the worker can add, remove and list them.
  initSourceEntries();
  // Nothing on this page can be edited by this person: say so once, in sight.
  if (!open && firstWhy) {
    const limited = (state.scope?.paths || []).some(p => p && p !== '*' && p !== '**');
    // A suggest-only editor was told by the first line (grants.js startLine).
    if (isSuggestMode() && !state.page?.path && (!state.sourceCaps || state.sourceCaps.source)) return;
    if (mode === 'editor' && limited && (!state.sourceCaps || state.sourceCaps.source)) renderScopeNote();
    else setStatus(firstWhy, 'idle', { hold: 12000 });
    return;
  }
  // Click-away saves, Esc reverts — the same semantics data-cms fields have.
  // Registered here so pages without source fields add no listeners.
  document.addEventListener('click', (e) => {
    if (sourceActive && !sourceActive.el.contains(e.target) && !e.target.closest('#kiln-toolbar') && !e.target.closest('.kiln-keeps-edit') && !e.target.closest('#kiln-modal')) {
      commitSourceEdit({ away: true });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sourceActive) cancelSourceEdit();
  });
  resumeSourceBuilds();
}

// ─── A page React draws ──────────────────────────────────────────────────────
// The words of an app are kept in words files and drawn by its script, which
// goes on drawing: elements come and go with tabs, menus and pages, and one
// element can be given another text. So the marked elements are looked up
// again after every drawing (reactLook), each shows its staged words, and an
// edit belongs to its reference and never to an element. What React asked an
// element to show is read from React (react-page.js), not from the page.

/** Whether this person may change the words `parsed` names, wherever they are shown. */
function reactMayEdit(parsed) {
  if (kindOfPlace(parsed)) return placeWhy(parsed) === null;
  return !!parsed && !lockReason({ parsed, caps: state.sourceCaps, paths: state.scope?.paths, adapter: cfg.adapter, seat: sourceSeat() });
}

/** The same for a picture or a link of an app: null when it can be changed here, else why not; undefined with a service that does not know them, and then nothing is offered. */
function placeWhy(parsed) {
  if (!state.sourceCaps?.addresses || !state.gh) return undefined;
  const why = lockReason({ parsed, caps: state.sourceCaps, paths: state.scope?.paths, adapter: cfg.adapter, seat: sourceSeat() });
  return why ? why.replace('to this text yet', 'to this picture yet').replace('and this text is kept', 'and this is kept') : null;
}

/** What react-attrs.js needs of the editor. */
function reactPlaces() {
  return appPlaces({ state, saved: reactSaved, chrome: KILN_CHROME, why: placeWhy, field: reactField, keep: reactKeep,
    read: readRichText, stage: stageSourcePending, toolbar: pictureToolbar, show: showPicture, say: setStatus, press: pressReact,
    picture: (file, parsed, place) => sitePicture(file, parsed.path, place),
    fromFiles: pictureFromFiles,
    paths: () => (mode === 'editor' ? state.scope?.paths || null : null),
    passing: (el) => !!reactPassing && (el === reactPassing || reactPassing.contains(el) || el.contains(reactPassing)),
    busy: () => !!(sourceActive || document.getElementById('kiln-toolbar') || document.getElementById('kiln-modal')),
    leave: () => { if (sourceActive) commitSourceEdit({ away: true }); document.getElementById('kiln-toolbar')?._kilnLeave?.(); },
    openLink: (el, link) => startSourceEditing(el, link.ref, { ...link.parsed, type: 'url' }),
    hint: sourceHint, unreach,
    reach: (el, name, why) => { if (why) sourceLockWhy.set(el, why); else sourceLockWhy.delete(el); reachSource(el, name); } });
}

/** A picture out of the site's files, to be shown before the site itself has it: an address in this browser, or null. */
async function pictureFromFiles(path) {
  const type = { webp: 'webp', png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', avif: 'avif' }[path.split('.').pop().toLowerCase()];
  if (!type) return null;
  const got = await state.gh.request('GET', `/repos/${cfg.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(cfg.branch || 'main')}`);
  if (!got?.content) return null;
  return URL.createObjectURL(new Blob([Uint8Array.from(atob(got.content.replace(/\s/g, '')), c => c.charCodeAt(0))], { type: `image/${type}` }));
}

/** History and Schedule for an app's words files: where the worker has them for content files. */
function reactFiles() {
  return reactOn && !!state.sourceCaps?.entries && !!state.gh && !isSuggestMode();
}

/** The field for a reference, made when it is first heard of: on the page, or in an edit brought back. */
function reactField(ref, was) {
  let f = state.sourceFields.get(ref);
  if (!f) {
    f = { parsed: parseSourceRef(ref), els: [], shown: [], boot: undefined, react: true };
    f.attr = kindOfPlace(f.parsed);
    state.sourceFields.set(ref, f);
  }
  if (was !== undefined && !state.sourceBase.has(ref)) state.sourceBase.set(ref, was);
  return f;
}

/**
 * `ref` holds `value` on GitHub by now, and `was` before: the running script may still draw `was`, or words from
 * before that, wherever its element comes. Those are then shown as they are now (reactLook).
 */
function reactKeep(ref, was, value) { keepWords(reactSaved, ref, was, value); }

async function initReactFields() {
  state.sourceFields = new Map();
  if (mode === 'editor' && state.scope?.mode === 'review') return;
  state.sourceCaps = await fetchSourceCaps();
  reactOn = true;
  besideAppDialogs({ win: window, doc: document, chrome: KILN_CHROME, escape: escapeKiln });
  window.addEventListener('pointerdown', (e) => { reactFinger = e.pointerType === 'touch' ? [e.clientX, e.clientY] : null; }, true);
  const words = (e) => e.target.closest('.kiln-field.kiln-source-field');
  quietPointer({ win: window, chrome: KILN_CHROME, typing: () => sourceActive?.el || null,
    takes: (e) => !reactPassing && !e.metaKey && !e.ctrlKey && !!words(e) && !(reactFinger && onIconBeside(words(e), ...reactFinger)) });
  // What was published from this browser and is not in the running script yet: shown wherever its element comes.
  for (const rec of readBuilds()) keepSaved(reactSaved, rec.files);
  places = reactPlaces();
  places.start();
  reactLook();
  reactWatcher = new MutationObserver((records) => {
    if (!records.some(reactMatters)) return;
    const a = sourceActive;
    // Moved to another place in a list while it is typed in: the browser takes the cursor out of it, and React, which
    // gives the focus back, sets it before the first letter.
    const moved = !!a?.surface && records.some(r => [...r.addedNodes].some(n => n === a.el || n.contains(a.el)));
    reactLook();
    if (moved && sourceActive === a && a.el.isConnected) { if (!a.surface.contains(document.activeElement)) a.surface.focus(); putCaret(a.surface, a.caret); }
  });
  reactWatcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [SOURCE_ATTR, PIECES_ATTR, INSIDE_ATTR, ATTRS_ATTR, 'class'] });
  document.addEventListener('selectionchange', () => { if (sourceActive?.surface) keepCaret(sourceActive); });
  document.addEventListener('click', (e) => {
    if (sourceActive && !sourceActive.el.contains(e.target) && !e.target.closest('#kiln-toolbar') && !e.target.closest('.kiln-keeps-edit') && !e.target.closest('#kiln-modal')) {
      commitSourceEdit({ away: true });
    }
  }, true);   // before the app's own click, which may take the element away
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sourceActive) cancelSourceEdit();
  });
  if (!document.querySelector('.kiln-field') && document.querySelector('.kiln-source-locked')) {
    const why = sourceLockWhy.get(document.querySelector('.kiln-source-locked'));
    if (why && !isSuggestMode()) setStatus(why, 'idle', { hold: 12000 });
  }
  reactUnsure = readBuilds().pop() || null;
  settleReact();
}

/**
 * An earlier visit's publish: is it in the app that runs here? Said by the
 * first of its texts that is on the page. Until one is, nothing is said.
 */
function settleReact() {
  const rec = reactUnsure;
  const stands = rec && savedStands(rec, (ref) => { const f = state.sourceFields.get(ref); return f?.attr ? f.drawn : f?.boot; });
  if (!stands) return;
  reactUnsure = null;
  if (stands === 'waiting') watchApp(rec.files, rec.at, rec); else forgetBuild(rec.sha);
}

/** Whether something on the page changed that the marked elements depend on. */
function reactMatters(r) {
  if (r.type === 'attributes') return r.attributeName !== 'class' || r.target.hasAttribute(SOURCE_ATTR) || r.target.hasAttribute(ATTRS_ATTR);
  const at = r.target.nodeType === 1 ? r.target : r.target.parentElement;
  if (!at || isKilnChrome(at) || sourceActive?.el.contains(at)) return false;
  if (at.closest(`[${SOURCE_ATTR}],[${INSIDE_ATTR}]`)) return true;
  const marked = `[${SOURCE_ATTR}],[${PIECES_ATTR}],[${INSIDE_ATTR}],[${ATTRS_ATTR}]`;
  return at.hasAttribute(PIECES_ATTR) || [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && (n.matches(marked) || n.querySelector(marked)));
}

/** Every marked element React has drawn, as it is now: named, editable or not, and showing what is staged. */
function reactLook() {
  // The app's pages are the ones it links to, on every page it was seen on (Search & jump).
  if (reactLinks.seen([...document.querySelectorAll('a[href]')].filter(a => !isKilnChrome(a)))) forgetPages();
  // Words with tags or code beside them: each gets an element of its own to be typed in.
  for (const el of document.querySelectorAll(`[${PIECES_ATTR}]`)) {
    if (isKilnChrome(el) || !reactHas(el)) continue;
    const own = wrapPieces(el, SOURCE_ATTR);
    if (!own) dressReact(el, el.getAttribute(PIECES_ATTR), null, true);
    else for (const p of own) if (sourceActive?.el !== p) settlePiece(p);
  }
  // A part that shows its words inside itself: the element there that holds them is the one to click.
  for (const el of document.querySelectorAll(`[${INSIDE_ATTR}]`)) {
    if (isKilnChrome(el) || !reactHas(el)) continue;
    const own = wrapInside(el, SOURCE_ATTR);
    if (!own) dressReact(el, el.getAttribute(INSIDE_ATTR), null, true);
    else for (const p of own) if (isPiece(p) && sourceActive?.el !== p) settlePiece(p);
  }
  for (const el of document.querySelectorAll(`[${SOURCE_ATTR}]`)) if (insideGone(el, SOURCE_ATTR)) el.removeAttribute(SOURCE_ATTR);
  const all = [...document.querySelectorAll(`[${SOURCE_ATTR}],[${PIECES_ATTR}],[${INSIDE_ATTR}]`)].filter(el => !isKilnChrome(el));
  const has = (el) => isPiece(el) || reactHas(el);
  reactAnySeen = reactAnySeen || all.some(has);
  const els = (reactAnySeen ? all.filter(has) : all).filter(el => el.hasAttribute(SOURCE_ATTR));
  // Being taken over by React changes nothing on the page that could be noticed: looked for again, for half a minute.
  clearTimeout(reactLater);
  const late = !all.every(has) || [...document.querySelectorAll(`[${ATTRS_ATTR}]`)].some(el => !isKilnChrome(el) && !reactHas(el));
  if (reactAnySeen && late && reactLaterN++ < 45) reactLater = setTimeout(reactLook, 700);
  const typing = sourceActive;
  let goOn = null;
  if (typing?.addressOnly) { if (places.linkOf(typing.el)?.ref !== typing.ref || !typing.el.isConnected) commitSourceEdit({ away: true }); }
  else if (typing && (!typing.el.isConnected || typing.el.getAttribute(SOURCE_ATTR) !== typing.ref)) {
    // The element being typed in is gone, or shows another text by now. Drawn again in the same moment, it is
    // typed on in the new one; otherwise what was typed is kept as an edit, to be seen when its element is back.
    goOn = els.find(el => el.getAttribute(SOURCE_ATTR) === typing.ref && !reactDressed.has(el)) || null;
    if (goOn) { sourceActive = null; if (typing.el.isConnected) endSourceEditing(typing); }
    else {
      // The element may be React's again, with other words in it: nothing is written into it any more.
      typing.taken = true;
      const f = state.sourceFields.get(typing.ref), i = f ? f.els.indexOf(typing.el) : -1;
      if (i !== -1) { typing.own = f.shown[i]; f.els.splice(i, 1); f.shown.splice(i, 1); }
      typing.surface = document.createElement('p');
      typing.surface.textContent = typing.typed;
      commitSourceEdit({ away: true });
    }
  }
  // An element React kept and gave words that are not marked: nothing of the editor's stays on it.
  for (const el of document.querySelectorAll('.kiln-source-field')) {
    if (reactDressed.has(el) && ![SOURCE_ATTR, PIECES_ATTR, INSIDE_ATTR].some(a => el.hasAttribute(a))) undressReact(el);
  }
  const now = new Map();
  for (const el of els) {
    const ref = el.getAttribute(SOURCE_ATTR);
    const parsed = parseSourceRef(ref);
    const drawn = drawnWords(el);
    // Words of its own, one text and no parts: anything else is React's to keep whole.
    const together = drawn === undefined || (el.children.length > 0 && sourceActive?.el !== el);
    if (parsed && !together) {
      if (!now.has(ref)) now.set(ref, { els: [], shown: [] });
      now.get(ref).els.push(el);
      now.get(ref).shown.push(drawn ?? (reactDressed.get(el) === ref ? reactField(ref).boot ?? el.textContent : el.textContent));
    }
    dressReact(el, ref, parsed, together);
  }
  for (const [ref, n] of now) {
    const f = reactField(ref);
    if (f.boot === undefined && firstWords(n.shown) !== undefined) {
      f.boot = firstWords(n.shown);
      state.sourceBase.set(ref, standsAt(reactSaved.get(ref), f.boot));
    }
    f.els = n.els;
    f.shown = n.shown;
  }
  for (const [ref, f] of state.sourceFields) {
    if (!now.has(ref)) { f.els = []; f.shown = []; } else syncSourceDom(ref);
  }
  places.look();
  if (goOn) typeOnReact(goOn, typing);
  if (reactUnsure) settleReact();
  reactWatcher?.takeRecords();   // what was written just now is not news
}

/** One marked element: what it is called, and whether it takes typing. React may write its class anew, so this is said again. */
function dressReact(el, ref, parsed, together) {
  const why = together ? PUT_TOGETHER
    : lockReason({ parsed, tag: el.tagName, caps: state.sourceCaps, paths: state.scope?.paths, adapter: cfg.adapter, seat: sourceSeat() });
  const has = (c, on) => { if (el.classList.contains(c) !== on) el.classList.toggle(c, on); };
  has('kiln-source-field', true);
  has('kiln-field', !why);
  has('kiln-source-locked', !!why);
  if (sourceActive?.el === el) has('kiln-editing', true);
  const first = !reactDressed.has(el);
  if (first) {
    el.addEventListener('click', reactClicked);
    el.addEventListener('input', () => {
      if (sourceActive?.el !== el) return;
      const held = el.cloneNode(true);
      for (const br of held.querySelectorAll('br')) br.replaceWith('\n');
      sourceActive.typed = held.textContent;
      keepCaret(sourceActive);
    });
    // A letter typed here is not a key of the app's (arrows on a row of tabs, a space on a button).
    for (const type of ['keydown', 'keypress', 'keyup']) el.addEventListener(type, (e) => {
      if (sourceActive?.el !== el || e.key === 'Escape' || e.key === 'Tab' || e.metaKey || e.ctrlKey) return;
      e.stopPropagation();
      // A space presses a button, when it is let go, and is never typed into one: it is written here.
      if (e.key !== ' ' || !el.closest('button, summary') || e.isComposing) return;
      e.preventDefault();
      if (type === 'keydown') document.execCommand('insertText', false, ' ');
    });
  }
  if (first || reactDressed.get(el) !== ref || (sourceLockWhy.get(el) || null) !== why) {
    reactDressed.set(el, ref);
    if (why) { sourceLockWhy.set(el, why); el.title = why; } else sourceLockWhy.delete(el);
    if (sourceActive?.el !== el) reachSource(el, parsed ? sourceLabel(parsed).split(' · ')[0] : undefined);
  }
}

function undressReact(el) {
  el.classList.remove('kiln-source-field', 'kiln-field', 'kiln-source-locked', 'kiln-modified', 'kiln-editing');
  if (!el.classList.length) el.removeAttribute('class');
  el.removeAttribute('title');
  unreach(el);
  sourceLockWhy.delete(el);
  reactDressed.set(el, null);   // its listeners stay, and do nothing without a mark
}

/** Where the cursor is in the box that is typed in, in letters from its start. */
function keepCaret(a) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !a.surface.contains(sel.anchorNode)) return;
  const r = document.createRange();
  r.selectNodeContents(a.surface);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  a.caret = r.toString().length;
}
function putCaret(surface, caret) {
  const text = surface.firstChild;
  if (text?.nodeType === 3) window.getSelection().collapse(text, Math.min(caret ?? text.length, text.length));
}

function reactClicked(e) {
  const el = e.currentTarget;
  if (reactPassing && (el === reactPassing || reactPassing.contains(el) || el.contains(reactPassing))) return;   // "Press the button"
  const part = pressable(e.target);
  if ((e.metaKey || e.ctrlKey) && part) return;
  if (e.detail && reactFinger && onIconBeside(el, ...reactFinger)) {   // the arrow was meant, as with a mouse
    if (sourceActive?.el === el) commitSourceEdit({ away: true });
    return;
  }
  const why = sourceLockWhy.get(el);
  if (why) {
    setStatus(why, 'idle', { hold: 9000 });
    if (!part) e.preventDefault();
    return;   // a link or a button that cannot be changed still works
  }
  const ref = el.getAttribute(SOURCE_ATTR);
  const f = state.sourceFields.get(ref);
  if (!f) return;
  e.preventDefault(); e.stopPropagation();
  if (!sourceActive || sourceActive.el !== el) startSourceEditing(el, ref, f.parsed);
}

/** "Press the button" and "Follow the link" in the toolbar: the click goes to the app, as a visitor's does. */
function pressReact(el) {
  const part = el.isConnected ? pressable(el) : null;
  if (!part) return;
  // A link that was changed: the app that runs here still leads to the old address, so the new one opens beside it.
  const to = places.leadsTo(part);
  if (to !== null) { window.open(new URL(to, location.href).href, '_blank', 'noopener'); return; }
  reactPassing = part;
  try { press(part, window); } finally { reactPassing = null; }
}

/** The element being typed in was drawn again as a new one: the typing goes on there, with the cursor where it was. */
function typeOnReact(el, was) {
  const address = tbAddress(), typed = address && !address.disabled ? address.value : null, there = document.activeElement === address;
  startSourceEditing(el, was.ref, was.parsed);
  if (typed !== null && tbAddress()) { tbAddress().value = typed; if (there) tbAddress().focus(); }
  const a = sourceActive;
  if (!a || a.el !== el) return;
  a.originalText = was.originalText;
  a.typed = was.typed;
  if (el.textContent !== was.typed) el.textContent = was.typed;
  putCaret(el, was.caret);
}

/** What was typed into an app's text, once it is done. */
function typedInReact(a) {
  // An element React took away, or gave to another text, holds what was typed no longer (reactLook).
  const words = isPiece(a.el) ? keepEdges(a.taken ? a.typed : a.surface.textContent, a.originalText) : a.taken ? a.typed : a.surface.textContent;
  // A browser writes a space at the end of a line as one that does not break; an app's words get the plain one. And
  // it writes a line break nobody typed after the last one, so that the cursor has somewhere to stand.
  const plain = /\u00a0/.test(a.originalText) ? words : words.replace(/\u00a0/g, ' ');
  return /\n$/.test(a.originalText) ? plain : plain.replace(/\n+$/, '');
}

/** Esc while a dialog of the app is open: what Kiln has open goes first (app-dialog.js). */
function escapeKiln() {
  const m = document.getElementById('kiln-modal');
  if (m) { if (!m.dataset.busy) m._kilnClose(); return true; }
  if (sourceActive) { cancelSourceEdit(); return true; }
  const menu = document.getElementById('kiln-fab-wrap')?._kilnMenu;
  if (menu?.open()) { menu.close(); return true; }
  return false;
}

/** An edit whose text is not on screen: where it was made. */
function sayWhereReact(ref) {
  const at = state.pendingSource.get(ref)?.page;
  setStatus(at && at !== location.pathname ? `That text is not on this page. You changed it on ${at}.` : 'That text is not on screen just now. Open the part of the page it is in.', 'idle', { hold: 9000 });
}

/** The menu's items that would write pages, menus or styles say that these are the app's. */
function appMenu(box, close) {
  for (const [what, says] of Object.entries(NOT_IN_APPS)) {
    const item = box.querySelector(`#kiln-${what}`);
    if (item) item.onclick = close(() => setStatus(says, 'idle', { hold: 9000 }));
  }
  const history = box.querySelector('#kiln-history');
  if (history) history.onclick = close(() => sourceHistoryPanel());
  const page = box.querySelector('#kiln-pagesettings');
  if (page) page.onclick = close(() => sourcePageSettings());
}

/** The scripts this page was loaded with, read once: what a newer build is compared with. */
let appScripts = null;
function appBefore() {
  appScripts = appScripts || readScripts([...document.querySelectorAll('script[src], link[rel~="modulepreload"][href]')].map(n => n.src || n.href)
    .filter(u => { try { const a = new URL(u); return a.origin === location.origin && /\.m?js$/.test(a.pathname) && !/\/kiln(-[a-z]+)?(\.min)?\.js$/.test(a.pathname); } catch { return false; } })
    .map(u => u.replace(/[?#].*$/, '')), (u) => appGet(u, 'default'));
  return appScripts;
}
async function appGet(address, cache = 'no-store') {
  const res = await fetch(address, { cache, credentials: 'same-origin' });
  return res.ok || cache === 'page' ? res.text() : null;
}

/**
 * A publish of an app's words, until it is on the site: the site itself is
 * asked (react-live.js), and what its host told GitHub only says whether to
 * go on waiting. `rec`: the record of an earlier visit's publish.
 */
function watchApp(committed, started, rec = null) {
  const sha = committed[committed.length - 1].sha;
  const mine = ++sourceWatch;
  const edits = committed.flatMap(c => c.refs || []);
  const maker = ownHosting(location.hostname);
  const hint = /^(Lovable|Bolt)$/.test(cfg.publishIn || '') ? cfg.publishIn : null;   // the owner said so: the site has an address of its own there
  const owner = mode === 'admin';
  const before = appBefore();
  let shown = '';
  const page = async (address) => {
    const u = new URL(address);
    u.searchParams.set('kilncb', String(Date.now()));
    const res = await fetch(u, { cache: 'no-store', credentials: 'same-origin' });
    return /html/i.test(res.headers.get('content-type') || 'html') ? res.text() : null;   // a host answers an app's inner address with its one page, whatever the status
  };
  const look = async () => {
    return lookLive({ edits, here: location.href, getPage: page, getScript: appGet, before: await before });
  };
  const say = (standing) => {
    if (standing === 'building') { if (shown !== standing) setStatus(SAVED_BUILDING_COPY, 'saving'); }
    else if (shown !== standing) setStatus(standing === 'slow' ? STILL_BUILDING_COPY : appSays(standing, { maker: maker || hint, owner }), 'saved', { hold: MOBILE_MQ.matches ? 20000 : 10 * 60 * 1000 });
    shown = standing;
  };
  const tick = async () => {
    if (mine !== sourceWatch) return;
    let live = false;
    try {
      live = await look();
      if (live === true) live = await stillThere(async () => (await look()) === true);
    } catch { live = false; }
    let signal = null;
    if (!live) {
      const { status, deployStatuses } = await buildSignals(sha);
      if ((status?.total_count || 0) > 0 || deployStatuses?.length) signal = resolveBuildState({ status, deployStatuses, elapsedMs: 0 });
      // Going back to an earlier version names no words to look for: there the host's word has to do.
      if (!edits.length && signal === 'published') live = true;
    }
    if (mine !== sourceWatch) return;
    if (live === 'over') { forgetBuild(sha); restStatus(); return; }   // somebody has published other words there since
    const elapsed = Date.now() - started;
    const standing = appStanding({ live, signal, elapsed, maker, hint });
    if (standing === 'live') {
      forgetBuild(sha);
      appScripts = scriptsNow(location.href, { getPage: page, getScript: appGet }).then(async now => now || await before, () => before);
      setStatus('Published ✓', 'saved');
      setStatusIdle();
      return;
    }
    if (standing === 'failed') { sourceBuildFailedBanner(committed, sha); return; }
    say(standing);
    if (Date.now() - watching < APP_WATCH_MS) setTimeout(tick, nextLook(elapsed, standing));
  };
  const watching = Date.now();
  if (!rec) say(appStanding({ maker }));
  setTimeout(tick, rec ? 500 : 3000);
}

/** GET /healthz once per boot; anything that isn't new-style JSON = old worker. */
async function fetchSourceCaps() {
  // Old workers say plain 'ok', and an unreachable worker gives null: read-only beats a dead Publish.
  return parseSourceCapabilities(await workerHealth());
}

/**
 * §10 read-only: it looks untouchable, and says why. The sentence is the
 * tooltip, and a click puts it in the status line, because a tooltip needs a
 * mouse that waits and a phone has none.
 */
function lockSourceField(el, why) {
  if (el.classList.contains('kiln-source-locked')) return;
  el.classList.add('kiln-source-field', 'kiln-source-locked');
  el.title = why;
  sourceLockWhy.set(el, why);
  // Reached by Tab like any part, it says what it is and why it can't be changed; Enter says it on the status line, as a click does.
  reachSource(el);
  el.addEventListener('click', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.target.closest('a')) return;
    // A link inside a read-only text is still a link.
    const link = e.target.closest('a[href]');
    if (link && link !== el && el.contains(link)) return;
    e.preventDefault();
    setStatus(why, 'idle', { hold: 9000 });
  });
}

function decorateSourceField(el, ref, parsed) {
  el.classList.add('kiln-field', 'kiln-source-field');
  el.title = sourceHint(parsed);
  reachSource(el, sourceLabel(parsed).split(' · ')[0]);   // in the tab order, with a name (keyboard.js), as an HTML part is
  el.addEventListener('click', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.target.closest('a')) return;
    if (el.classList.contains('kiln-source-locked')) return;   // made read-only since (keepTheirs): its own click says why
    e.preventDefault(); e.stopPropagation();
    if (!sourceActive || sourceActive.el !== el) startSourceEditing(el, ref, parsed);
  });
}

function startSourceEditing(el, ref, parsed) {
  if (sourceActive && sourceActive.el !== el) commitSourceEdit();
  // An in-progress data-cms edit commits first (its click-away can't see this
  // click — decorateSourceField stopped propagation).
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  // A link whose address is the field: its words are not, so only the address is typed.
  if (isReachable(el)) typing(el, sourcePartName(el), isBody(parsed));   // a text box named for the part while it is typed in
  const link = places?.linkOf(el) || null;   // the link an app's text is, or is in
  if (el.tagName === 'A' && parsed.type === 'url') {
    sourceActive = { el, surface: el, ref, parsed, link, addressOnly: true };
    el.classList.add('kiln-editing');
    renderSourceToolbar(el, ref, parsed);
    tbAddress()?.focus();
    return;
  }
  const surface = sourceSurface(el, parsed);
  sourceActive = { el, surface, ref, parsed, link, originalText: surface.textContent };
  el.classList.add('kiln-editing');
  // Source values are text, not markup (§6 degrades every type to string in
  // v1) — prefer plaintext-only where the browser has it.
  surface.setAttribute('contenteditable', 'plaintext-only');
  if (!surface.isContentEditable) surface.setAttribute('contenteditable', 'true');
  surface.focus();
  const range = document.createRange();
  range.selectNodeContents(surface);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  renderSourceToolbar(el, ref, parsed);
  if (reactOn) sourceActive.typed = sourceActive.originalText;
  // The page may show a date or a number in the site's own way ("September
  // 20, 2026"). What is typed here is the value itself: say how it is written.
  if (!typedValue(surface.textContent, parsed.type).ok) setStatus(typeHint(parsed.type), 'idle', { hold: 12000 });
}

/** The field is no longer being typed in: nothing of the editing is left on it. */
function endSourceEditing(a) {
  sourceAtRest(a.el);
  a.surface.removeAttribute('contenteditable');
  if (a.taken) a.el.removeAttribute('contenteditable');   // its own box, which `surface` no longer is (reactLook)
  if (a.surface.getAttribute('style') === '') a.surface.removeAttribute('style');   // a browser leaves an empty one behind
  a.el.classList.remove('kiln-editing');
}

/** Click-away/Done for a source field: stage its text if it changed (§10). */
function commitSourceEdit(opts = {}) {
  closeSourceBox(opts);
  boxClosed();
}
/** The box is closed: words of it that were kept while it was open, and not staged, go from the copy in the browser. */
function boxClosed() {
  if (!openKept || sourceActive) return;
  openKept = false;
  savePendingToStorage();
}
function closeSourceBox(opts) {
  const a = sourceActive;
  if (!a) return;
  if (a.rich) { commitRichSource(opts); return; }
  // The link's address, typed in the toolbar: read before the toolbar goes.
  const hrefRef = a.link?.ref || (a.addressOnly ? a.ref : sourceHrefOf.get(a.el));
  const box = hrefRef ? tbAddress() : null, address = box && !box.disabled ? box.value : undefined;
  const putAddress = () => { if (address !== undefined) { if (a.link) places.put(a.link, address); else stageSourceAttr(hrefRef, address); } };
  sourceActive = null;
  if (a.addressOnly) {
    a.el.classList.remove('kiln-editing');
    removeToolbar();
    putAddress();
    sourceAtRest(a.el);
    return;
  }
  endSourceEditing(a);
  removeToolbar();
  putAddress();
  // Where Enter was pressed WebKit puts an element and Chromium a line break:
  // either way it is a line break.
  for (const br of a.surface.querySelectorAll('br')) br.replaceWith('\n');
  const value = reactOn ? typedInReact(a) : a.surface.textContent;
  // Anything else a browser left in an entry's one paragraph goes: the
  // paragraph holds words and nothing else.
  if (a.surface.children.length) a.surface.textContent = value;
  if (value === a.originalText) return;   // nothing was typed here
  const f = state.sourceFields.get(a.ref);
  const base = state.sourceBase.get(a.ref);
  const prev = state.pendingSource.get(a.ref);
  // A date that is not a date, a number that is not one: nothing is staged,
  // the words that were there come back, and the line says how to write it.
  const typed = typedValue(value, a.parsed.type);
  if (!typed.ok) {
    a.surface.textContent = a.originalText;
    setStatus(`“${value.trim().slice(0, 40)}” was not kept. ${typed.why}`, 'error');
    return;
  }
  // Back to what this place showed before any edit → un-stage (undoable).
  const kept = keptText(value, a.parsed.type);
  // What the site's own schema takes (a length, a full address, one of a
  // list): said now, rather than by a build that fails after Publish.
  const no = reactOn && !kept.trim() ? NOT_EMPTY : kept !== state.sourceBase.get(a.ref) ? schemaSays(a.parsed, kept) : null;
  if (no) {
    a.surface.textContent = a.originalText;
    setStatus(`${kept.trim() ? `“${kept.trim().slice(0, 40)}”` : 'That'} was not kept. ${no}`, 'error', { hold: 12000 });
    return;
  }
  const own = base === f.boot ? a.own ?? f.shown[f.els.indexOf(a.el)] : base;
  if (prev && (kept === own || kept === base)) stageSourcePending(a.ref, null);
  else if (kept === (prev ? prev.value : own)) syncSourceDom(a.ref);   // only spaces were typed around it
  else stageSourcePending(a.ref, kept);
}

/** Esc: throw the in-progress edit away (staged value, else the pre-edit text). */
function cancelSourceEdit() {
  const a = sourceActive;
  if (!a) return;
  if (a.rich) { cancelRichSource(); return; }
  sourceActive = null;
  if (a.addressOnly) { a.el.classList.remove('kiln-editing'); removeToolbar(); backToSourcePart(a.el); return; }
  endSourceEditing(a);
  a.surface.textContent = a.originalText;
  removeToolbar();
  backToSourcePart(a.el);   // Esc leaves the box and the keyboard stays on the part
  boxClosed();
}

// ─── Formatted text from the content files ───────────────────────────────────
// An entry's text (or a field stamped ?type=markdown) is Markdown in the file
// and HTML on the page. It is edited with the same toolbar as a plain HTML
// site; when the person is done the editor writes Markdown back, changed only
// where the page was (source-rich.js, adapters/markdown.js).

function decorateRichSource(el, ref, parsed) {
  const f = state.sourceFields.get(ref);
  if (f && f.richHtml === undefined) { f.richHtml = el.innerHTML; f.richWords = sheetWords(el); }
  el.classList.add('kiln-field', 'kiln-source-field', 'kiln-source-rich');
  el.title = sourceHint(parsed);
  reachSource(el, sourceLabel(parsed).split(' · ')[0]);
  el.addEventListener('click', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.target.closest('a')) return;
    if (el.classList.contains('kiln-source-locked')) return;
    // A part kept as the file has it says so, and takes no typing.
    const kept = e.target.closest(`[${KEEP_ATTR}^="b"]`);
    if (kept && el.contains(kept)) { e.preventDefault(); e.stopPropagation(); setStatus(keepSentence(kept), 'idle', { hold: 9000 }); return; }
    // A picture in the text: replaced, and described, from its own toolbar.
    const pic = sourceMedia && e.target.tagName === 'IMG' && el.contains(e.target) ? e.target : null;
    if (pic) {
      e.preventDefault(); e.stopPropagation();
      if (sourceActive?.el === el) openInlinePicture(el, pic, parsed);
      else startRichSource(el, ref, parsed).then(() => { if (sourceActive?.el === el) openInlinePicture(el, pic, parsed); });
      return;
    }
    if (sourceActive && sourceActive.el === el) return;
    e.preventDefault(); e.stopPropagation();
    startRichSource(el, ref, parsed);
  });
}

/** Read what the field holds in the file now: the Markdown the page was made from. */
async function readRichText(parsed) {
  const data = await ask('/source/read', { method: 'POST',
    body: { repo: cfg.repo, branch: cfg.branch || 'main', adapter: cfg.adapter || 'astro', file: parsed.path, pointer: parsed.rawPointer } });
  return typeof data.value === 'string' ? data.value : String(data.value ?? '');
}

let richTurn = 0;   // which box was asked for last: a text is read from its file first, and another box may be opened meanwhile
async function startRichSource(el, ref, parsed) {
  const turn = ++richTurn;
  if (sourceActive && sourceActive.el !== el) commitSourceEdit({ away: true });
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const f = state.sourceFields.get(ref);
  if (!f) return;
  if (!f.richPrep) {
    setStatus('Reading the text from the site’s files…', 'saving');
    let text;
    try { text = f.richRead !== undefined ? f.richRead : await readRichText(parsed); }
    catch (err) {
      console.warn('[kiln] could not read', parsed.path, err);
      setStatus(prepSentence('unreadable'), 'error', { hold: 9000 });
      return;
    }
    if (turn !== richTurn || sourceActive || state.active) {   // the person went on to another box: it stays theirs
      f.richRead = text;
      if (turn === richTurn) setStatus('', 'idle');
      return;
    }
    // Matched against the page as it was before any edit staged here; the
    // place on the page shows the staged edit, which already carries the marks.
    const pend = state.pendingSource.get(ref);
    let target = el;
    if (pend?.html !== undefined) { target = document.createElement('div'); target.innerHTML = f.richHtml; }
    const r = richPrepare(target, text, { mdx: /\.mdx$/i.test(parsed.path) });
    if (!r.ok) {
      console.warn('[kiln] formatted text not matched to its file:', parsed.path, r.why, r.at ?? '');
      setStatus(prepSentence(r.why), r.why === 'changed' ? 'idle' : 'error', { hold: 12000 });
      if (!pend) { el.classList.remove('kiln-field'); lockSourceField(el, prepSentence(r.why)); }
      return;
    }
    f.richRead = text;
    f.richPrep = r.prep;
    if (!pend) f.richHtml = el.innerHTML;   // the page with the marks on what is kept
    setStatus('', 'idle');
  }
  sourceActive = { el, ref, parsed, rich: true, startHtml: el.innerHTML };
  if (isReachable(el)) typing(el, sourcePartName(el), true);
  el.classList.add('kiln-editing');
  el.contentEditable = 'true';
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* an older browser: a DIV is read as a paragraph */ }
  el.addEventListener('beforeinput', guardKept);
  el.focus();
  openedWith = opening(el);
  window.getSelection().collapse(...endOf(el));
  richToolbar(el, parsed);
}

/** Typing may not take away a part kept as the file has it. */
function guardKept(e) {
  const a = sourceActive;
  if (!a?.rich || !/^delete|^insertFromPaste|^insertReplacementText|^insertText/.test(e.inputType || '')) return;
  const ranges = typeof e.getTargetRanges === 'function' ? e.getTargetRanges() : [];
  for (const r of ranges) {
    if (r.collapsed) continue;
    const range = document.createRange();
    try { range.setStart(r.startContainer, r.startOffset); range.setEnd(r.endContainer, r.endOffset); } catch { continue; }
    const kept = [...a.el.querySelectorAll(`[${KEEP_ATTR}^="b"]`)].find(k => range.intersectsNode(k));
    if (kept) { e.preventDefault(); setStatus(keepSentence(kept), 'idle', { hold: 9000 }); return; }
  }
}

function endRichSource(a) {
  sourceAtRest(a.el);
  a.el.removeEventListener('beforeinput', guardKept);
  a.el.removeAttribute('contenteditable');
  a.el.classList.remove('kiln-editing');
}

/** Done, or a click away: the page's text is written back as Markdown, and staged. */
function commitRichSource(opts = {}) {
  const a = sourceActive;
  if (!a?.rich) return;
  const f = state.sourceFields.get(a.ref);
  const held = tidyTyped(copyTyped(a.el), openedWith);   // the page can hold it so (list-button.js)
  const r = f?.richPrep ? richPlan(held, f.richPrep) : { unchanged: true };
  if (r.error) {
    console.warn('[kiln] formatted text not written:', a.ref, r.error);
    if (!opts.away) { setStatus(planSentence(r.error), 'error', { hold: 12000 }); return; }
    // Clicked away from a change that cannot be written: it is put back, and said.
    sourceActive = null;
    endRichSource(a);
    removeToolbar();
    a.el.innerHTML = a.startHtml;
    setStatus(`${planSentence(r.error).replace(/ Press Revert[^.]*\.| Type it[^.]*\.$/, '')} The text is back as it was.`, 'error', { hold: 12000 });
    return;
  }
  sourceActive = null;
  endRichSource(a);
  removeToolbar();
  const pend = state.pendingSource.get(a.ref);
  if (r.unchanged) {
    if (pend) stageSourcePending(a.ref, null);   // back to how the file has it: nothing to publish
    return;
  }
  if (held.innerHTML !== a.el.innerHTML) a.el.innerHTML = held.innerHTML;
  if (pend && pend.value === r.text) return;
  const entry = { value: r.text, md: true, html: a.el.innerHTML, words: sheetWords(a.el) };
  if (f.parsed.type) entry.type = f.parsed.type;
  stageSourcePending(a.ref, entry);
}

/** Esc or Revert: the text goes back to how it was when this edit began. */
function cancelRichSource() {
  const a = sourceActive;
  if (!a?.rich) return;
  sourceActive = null;
  endRichSource(a);
  a.el.innerHTML = a.startHtml;
  removeToolbar();
  backToSourcePart(a.el);
}

// ─── Pictures and link addresses from the content files ──────────────────────
// A picture field holds the path of a picture in the repository. "Replace
// picture…" makes the chosen file web-sized (WebP, or JPEG where a browser
// such as Safari cannot write WebP), puts it in the folder the field's picture
// is in now, and stages the field's new path; the file is committed before the
// content file that names it (publish). A picture in an entry's text is
// replaced the same way from inside the text. A link's address is typed in the
// toolbar, beside its words.

let sourceMedia = false;               // the worker takes pictures and addresses back (initSourceFields)
const sourceHrefOf = new WeakMap();    // a link → the ref of its address field
const sourceAltOf = new WeakMap();     // a picture → the ref of its description field

/** The description and address fields named beside pictures and links: [{ el, attr, ref, parsed }]. */
function registerSourceCompanions() {
  const out = [];
  for (const [attr, tag, map] of [['alt', 'IMG', sourceAltOf], ['href', 'A', sourceHrefOf]]) {
    for (const el of document.querySelectorAll(`[${SOURCE_ATTR}-${attr}]`)) {
      if (isKilnChrome(el) || el.tagName !== tag) continue;
      const ref = el.getAttribute(`${SOURCE_ATTR}-${attr}`);
      const parsed = parseSourceRef(ref);
      if (!parsed || isBody(parsed)) continue;
      const shown = el.getAttribute(attr) ?? '';
      let f = state.sourceFields.get(ref);
      if (!f) { f = { parsed, els: [], shown: [], boot: shown }; state.sourceFields.set(ref, f); }
      (f.attrEls = f.attrEls || []).push({ el, attr, shown });
      if (!state.sourceBase.has(ref)) state.sourceBase.set(ref, shown);
      map.set(el, ref);
      out.push({ el, attr, ref, parsed });
    }
  }
  return out;
}

/** Every element that shows a field, its words or one of its attributes. */
function sourceFieldEls(f) {
  return f ? [...f.els, ...(f.attrEls || []).map(a => a.at || a.el)] : [];
}

/** /kiln-schema.json, once per page: the site's own collection schemas, or nothing. */
let siteSchemaRead = null;
function loadSiteSchema() {
  if (!siteSchemaRead) {
    siteSchemaRead = fetch(new URL('/kiln-schema.json', location.href), { credentials: 'omit' })
      .then(res => (res.ok ? res.json() : null))
      .then(doc => { state.siteSchema = readSchemaDoc(doc) ? doc : null; return state.siteSchema; })
      .catch(() => null);
  }
  return siteSchemaRead;
}

/** The schema of one field, when the site publishes one: { node, required } or null. */
function sourceSchema(parsed) {
  if (!parsed?.collection || parsed.pointer[0] !== 'frontmatter') return null;
  return fieldSchema(state.siteSchema, parsed.collection, parsed.pointer.slice(1));
}

/** Whether the site's schema takes `value` for this field: null, or the sentence that says what it needs. */
function schemaSays(parsed, value) {
  const p = valueProblem(sourceSchema(parsed), value);
  return p ? problemSentence(p) : null;
}

function decorateSourcePicture(img, ref, parsed) {
  img.classList.add('kiln-field', 'kiln-source-field');
  img.title = parsed ? sourceHint(parsed) : 'Edit: Picture description';
  reachSource(img, parsed ? sourceLabel(parsed).split(' · ')[0] : 'Picture');
  if (ref) {
    const f = state.sourceFields.get(ref);
    f.picture = true;
    // What each picture showed, to show again when its edit is dropped.
    f.pictureWas = f.els.map(el => ({ src: el.getAttribute('src'), srcset: el.getAttribute('srcset'), sizes: el.getAttribute('sizes') }));
  }
  img.addEventListener('click', (e) => {
    if (img.classList.contains('kiln-source-locked')) return;
    e.preventDefault(); e.stopPropagation();
    openSourcePicture(img, ref, parsed);
  });
}

/** Show a picture's new file before it is on the site, or what it showed before. */
function showPicture(img, src, was) {
  if (src) {
    img.setAttribute('src', src);
    img.removeAttribute('srcset');   // a responsive picture would go on showing its old files
    img.removeAttribute('sizes');
    return;
  }
  if (!was) return;
  for (const name of ['src', 'srcset', 'sizes']) {
    if (was[name] === null || was[name] === undefined) img.removeAttribute(name);
    else img.setAttribute(name, was[name]);
  }
}

/** A field's value as the file holds it now, read through the worker (and kept for this page). */
async function readSourceValue(ref, parsed) {
  const f = state.sourceFields.get(ref);
  if (f?.read !== undefined) return f.read;
  const value = await readRichText(parsed);
  if (f) f.read = value;
  return value;
}

/** A picture field's toolbar: Replace picture…, its description, Done. */
async function openSourcePicture(img, ref, parsed) {
  if (sourceActive) commitSourceEdit({ away: true });
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const altRef = sourceAltOf.get(img) || null;
  let target = null;
  if (ref) {
    setStatus('Reading the picture from the site’s files…', 'saving');
    let value;
    try { value = await readSourceValue(ref, parsed); }
    catch (err) {
      console.warn('[kiln] could not read', parsed.path, err);
      setStatus('The file this picture comes from could not be read, so it can’t be replaced right now. Reload the page to try again.', 'error', { hold: 9000 });
      return;
    }
    setStatus('', 'idle');
    await loadSiteSchema();
    target = pictureTarget({ file: parsed.path, value, paths: mode === 'editor' ? (state.scope?.paths || null) : null, field: sourceSchema(parsed) });
  }
  pictureToolbar(img, {
    label: parsed ? sourceLabel(parsed).split(' · ')[0] : 'Picture',
    target,
    alt: altRef ? sourceText(altRef, img, 'alt') : null,
    replace: (file) => replaceSourcePicture(img, ref, parsed, target.place, file),
    done: (alt) => { if (altRef) stageSourceAttr(altRef, alt); },
  });
}

/** What a field shows now on this element: the staged value, else the base, else the page's own. */
function sourceText(ref, el, attr) {
  const pend = state.pendingSource.get(ref);
  if (pend) return String(pend.value ?? '');
  return el.getAttribute(attr) ?? '';
}

/**
 * The picture toolbar, for a picture field and for a picture in a text.
 * o: { label, target ({ place } | { why, sentence } | null: no file field),
 *      alt (the description, or null when there is no field for it),
 *      replace(file), done(alt, href),
 *      href ({ value, page }: the address of the link it is in, or none),
 *      press ({ link, go }: the link or button of the app it is in, or none) }
 */
function pictureToolbar(img, o) {
  removeToolbar();
  const tb = document.createElement('div');
  tb.id = 'kiln-toolbar';
  tb.innerHTML = `
    ${TB_GRIP}
    <span class="kiln-tb-label">${escapeHtml(o.label)}</span>
    ${o.target ? '<button class="kiln-tb-fmt kiln-tb-attach" data-act="replace">Replace picture…</button>' : ''}
    ${o.target?.place && canCrop(largestAddress(img)) ? '<button class="kiln-tb-fmt" data-act="crop" title="Choose which part of the picture stays">Crop</button>' : ''}
    ${o.alt !== null ? `<input class="kiln-href-input" data-act="alt" type="text" value="${escapeHtml(o.alt)}"
      placeholder="Describe this picture" title="What the picture shows, for people who can’t see it" aria-label="Picture description">` : ''}
    ${o.href ? addressBox(o.href.value, o.href.page) : ''}
    ${o.press ? `<button class="kiln-tb-fmt" data-act="press">${o.press.link ? 'Follow the link' : 'Press the button'}</button>` : ''}
    <button class="kiln-tb-save" data-act="done">Done</button>`;
  // Named and walked like the HTML picture toolbar (keyOnPart): Esc puts it away and the keyboard goes back to the picture.
  tb.setAttribute('role', 'toolbar');
  tb.setAttribute('aria-label', `Picture tools: ${o.label}`);
  tb._kilnFor = img;
  tb._kilnPicture = true;
  if (o.back) tb._kilnBack = o.back;
  document.body.appendChild(tb);
  if (reactOn) insideAppDialog(tb);
  positionToolbar(tb, img);
  makeToolbarDraggable(tb);
  img.classList.add('kiln-editing');
  const altInput = tb.querySelector('[data-act="alt"]'), hrefInput = tb.querySelector('[data-act="href"]');
  let away = null;
  const finish = () => {
    document.removeEventListener('click', away, true);
    img.classList.remove('kiln-editing');
    const alt = altInput ? altInput.value : null, href = hrefInput ? hrefInput.value : null;
    tb.remove();
    o.done(alt, href);
    if (isReachable(img)) sourceAtRest(img);
  };
  tb._kilnLeave = finish;
  const replace = tb.querySelector('[data-act="replace"]');
  if (replace) replace.onclick = (e) => {
    e.stopPropagation();
    if (!o.target.place) { setStatus(o.target.sentence, 'idle', { hold: 12000 }); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => { if (input.files[0]) o.replace(input.files[0]); };
    input.click();
  };
  const crop = tb.querySelector('[data-act="crop"]');
  if (crop) crop.onclick = (e) => { e.stopPropagation(); cropPicture(img, o.replace); };
  for (const box of [altInput, hrefInput]) if (box) box.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } };
  const go = tb.querySelector('[data-act="press"]');
  if (go) go.onclick = (e) => { e.stopPropagation(); finish(); o.press.go(); };
  tb.querySelector('[data-act="done"]').onclick = (e) => { e.stopPropagation(); finish(); };
  away = (e) => {
    if (!tb.isConnected) { document.removeEventListener('click', away, true); return; }
    if (tb.contains(e.target) || e.target === img || e.target.closest('#kiln-modal')) return;
    finish();
  };
  setTimeout(() => document.addEventListener('click', away, true), 0);
  if (keyOpened === img) { keyOpened = null; toolItems(tb)[0]?.focus(); }
  return tb;
}

/**
 * A chosen file as a picture for the site: web-sized, in the format the
 * browser can write (WebP; JPEG or PNG where it cannot), checked against what
 * the site takes, and queued to be committed with Publish.
 * Returns { value (what the field will say), display (an address to show it now), path } or null.
 */
async function sitePicture(file, owner, place) {
  setStatus('Adding the picture…', 'saving');
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { setStatus('That file could not be read as a picture. Choose a JPEG, PNG or WebP picture.', 'error', { hold: 9000 }); return null; }
  const pic = await bitmapToScaled(bmp, Math.min(bmp.width, 2400));
  const path = `${place.folder}/${pictureFileName(file.name, pic.ext, Date.now().toString(36))}`;
  const head = new Uint8Array(await pic.blob.slice(0, 64).arrayBuffer());
  const no = uploadProblem(path, { size: pic.blob.size, head });
  if (no) { setStatus(no.error, 'error', { hold: 12000 }); return null; }
  stageBinary(path, pic.base64);   // committed with Publish, before the file that names it
  return { value: pictureValue(owner, place, path, place.publicDir ? { publicDir: place.publicDir } : undefined), display: URL.createObjectURL(pic.blob), path };
}

async function replaceSourcePicture(img, ref, parsed, place, file) {
  const pic = await sitePicture(file, parsed.path, place);
  if (!pic) return false;
  stageSourcePending(ref, { value: pic.value, display: pic.display, upload: pic.path });
  setStatus('Picture added. Publish to put it on the site.', 'saved');
}

/** Stage a picture description or a link address from the toolbar, when it changed and the site takes it. */
function stageSourceAttr(ref, typed) {
  const f = state.sourceFields.get(ref);
  if (!f || typed === null || typed === undefined) return;
  const isAddress = f.parsed.type === 'url' || f.attrEls?.some(a => a.attr === 'href');
  const value = isAddress ? addressValue(typed) : String(typed);
  const pend = state.pendingSource.get(ref);
  const base = state.sourceBase.get(ref);
  if (value === (pend ? pend.value : base)) return;
  if (isAddress) {
    const t = typedValue(value, 'url');
    if (!t.ok) { setStatus(`“${value.slice(0, 40)}” was not kept. ${t.why}`, 'error', { hold: 12000 }); return; }
  }
  const no = schemaSays(f.parsed, value);
  if (no) { setStatus(`${value ? `“${value.slice(0, 40)}”` : 'That'} was not kept. ${no}`, 'error', { hold: 12000 }); return; }
  stageSourcePending(ref, value === base ? null : value);
}

/** A picture inside an entry's text, clicked while the text is being edited. */
function openInlinePicture(el, pic, parsed) {
  const f = [...state.sourceFields.values()].find(x => x.els.includes(el));
  const prep = f?.richPrep;
  const k = pic.getAttribute(KEEP_ATTR);
  const info = pic.hasAttribute('data-kiln-md-src')
    ? { url: pic.getAttribute('data-kiln-md-src'), alt: pic.getAttribute('alt') || '' }
    : (prep && k !== null && /^\d+$/.test(k) ? inlinePicture(prep.kept[Number(k)], prep.opts?.refs) : null);
  if (!info) { setStatus('This picture is kept as the file has it, so it can’t be changed here. Ask the site’s owner to change it.', 'idle', { hold: 9000 }); return; }
  const target = pictureTarget({ file: parsed.path, value: info.url, paths: mode === 'editor' ? (state.scope?.paths || null) : null });
  const back = () => richToolbar(el, parsed);
  // Set apart from the file's own words: from here on the picture is written from the page.
  const own = () => { pic.removeAttribute(KEEP_ATTR); if (!pic.hasAttribute('data-kiln-md-src')) pic.setAttribute('data-kiln-md-src', info.url); };
  pictureToolbar(pic, {
    label: 'Picture in the text',
    back: el,
    target,
    alt: pic.getAttribute('alt') || '',
    replace: async (file) => {
      const made = await sitePicture(file, parsed.path, target.place);
      if (!made) return;
      own();
      pic.setAttribute('data-kiln-md-src', made.value);
      showPicture(pic, made.display);
      setStatus('Picture added. Press Done on the text, then Publish.', 'saved');
    },
    done: (alt) => {
      if (alt !== null && alt !== (pic.getAttribute('alt') || '')) { own(); pic.setAttribute('alt', alt); }
      if (sourceActive?.el === el) back();
    },
  });
}

/** The toolbar of a formatted text being edited. */
function richToolbar(el, parsed) {
  renderToolbar(el, null, { markdown: true, label: sourceLabel(parsed).split(' · ')[0],
    onSave: () => commitSourceEdit(), onCancel: () => cancelSourceEdit() });
}

// ─── Entries: add, copy, remove, drafts, order, schedule, History ────────────
// A page a generator built shows entries of collections: a list of posts, or
// one post. Where the worker can (`sourceEntries`), each element stamped
// data-kiln-entry gets an Entry button, the menu's "New post or page" adds an
// entry to a collection on the page, "Entries & drafts" lists a collection's
// entries with their drafts, and History and Page settings work on the
// page's own entry file. Adding, copying and removing are commits the moment
// they are asked for (each asked in the editor's own box first); a draft
// mark, a new order and Page settings are staged like any edit and published
// with Publish. The decisions are in source-entries.js.

let sourceEntriesOn = false;     // the worker adds, removes, lists and schedules entries
const entryInfo = new Map();     // file → { file, collection, els: [] }

/** 'src/content/posts/a.md?c=posts' → { file, collection } or null. */
function parseEntryRef(v) {
  const [p, q = ''] = String(v || '').split('?');
  const file = safeSourcePath(p);
  if (!file) return null;
  const c = /(?:^|&)c=([A-Za-z0-9_-]{1,64})(?:&|$)/.exec(q);
  return { file, collection: c ? c[1] : null };
}

/** The worker, for an entry: the repository, the branch and the adapter go with every call. */
function entryCall(path, body) {
  return ask(path, { method: 'POST', body: { repo: cfg.repo, branch: cfg.branch || 'main', adapter: cfg.adapter || 'astro', ...body } });
}

/** An entry's title as the page shows it, else its file's name in words. */
function entryTitle(file) {
  for (const [ref, f] of state.sourceFields || []) {
    if (f.hidden || f.parsed.path !== file || f.parsed.pointer.join('/') !== 'frontmatter/title') continue;
    const v = state.pendingSource.get(ref)?.value ?? state.sourceBase.get(ref) ?? f.shown?.[0];
    if (v && String(v).trim()) return String(v).trim();
  }
  return readableName(file.split('/').pop().replace(/\.[^.]+$/, ''));
}

/** Which collection a file is in, from what the page says about it. */
function entryCollection(file) {
  if (entryInfo.get(file)?.collection) return entryInfo.get(file).collection;
  for (const f of state.sourceFields?.values() || []) if (f.parsed.path === file && f.parsed.collection) return f.parsed.collection;
  // An entry the page does not show (a draft): the collection whose folder it is in.
  for (const c of state.sourceCollections?.values() || []) if (c.folder && file.startsWith(`${c.folder}/`)) return c.name;
  return null;
}

function initSourceEntries() {
  for (const el of document.querySelectorAll('[data-kiln-entry]')) {
    if (isKilnChrome(el)) continue;
    const e = parseEntryRef(el.getAttribute('data-kiln-entry'));
    if (!e) continue;
    if (!entryInfo.has(e.file)) entryInfo.set(e.file, { file: e.file, collection: e.collection, els: [] });
    entryInfo.get(e.file).els.push(el);
  }
  // The page's own entry: the one whose text is on it, else the one entry it shows.
  const bodies = [...(state.sourceFields?.values() || [])].filter(f => isBody(f.parsed)).map(f => f.parsed.path);
  const own = bodies[0] || (entryInfo.size === 1 ? [...entryInfo.keys()][0] : null);
  state.pageEntry = own ? { file: own, collection: entryCollection(own) } : null;
  state.sourceCollections = collectionsOn([
    ...[...(state.sourceFields?.values() || [])].map(f => f.parsed),
    ...[...entryInfo.values()].map(e => ({ path: e.file, collection: e.collection })),
  ]);
  sourceEntriesOn = !!state.sourceCaps?.entries && !!state.gh && !cfg.sandbox && !sourceSeat();
  if (!sourceEntriesOn) return;
  const menuItem = document.getElementById('kiln-entries');
  if (menuItem && state.sourceCollections.size) menuItem.hidden = false;
  for (const info of entryInfo.values()) {
    for (const el of info.els) {
      if (el.querySelector(':scope > .kiln-entry-ctl') || el.previousElementSibling?.classList.contains('kiln-entry-ctl')) continue;
      el.classList.add('kiln-entry');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kiln-entry-ctl';
      b.textContent = 'Entry';
      b.setAttribute('aria-label', `Entry: ${entryTitle(info.file)}`);
      // A card is often a link: pressing its button must not open the page.
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openEntryPanel(info.file); }, true);
      // An element that is itself a field (its text, say) keeps its inside to itself: the button goes just before it.
      if (el.hasAttribute(SOURCE_ATTR)) { b.classList.add('kiln-entry-ctl-before'); el.before(b); }
      else el.appendChild(b);
    }
  }
  // "Add an entry" after the last one of each collection on the page.
  if (hasFeature('newpost')) {
    for (const c of state.sourceCollections.values()) {
      const els = [...entryInfo.values()].filter(e => e.collection === c.name).flatMap(e => e.els);
      const last = els[els.length - 1];
      if (els.length < 2) continue;   // one entry's own page: "New post or page" in the menu adds one
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'kiln-entry-add';
      add.textContent = '＋ Add an entry';
      add.setAttribute('aria-label', `Add an entry to ${readableName(c.name)}`);
      add.onclick = (e) => { e.preventDefault(); e.stopPropagation(); newEntryPanel({ collection: c.name }); };
      const list = last.parentElement && /^(UL|OL|TBODY|TABLE|DL)$/.test(last.parentElement.tagName) ? last.parentElement : last;
      list.after(add);
    }
  }
}

/** The pending marker on an entry's own elements, while any field of its file waits for Publish. */
function markEntry(file) {
  const any = [...state.pendingSource.keys()].some(ref => parseSourceRef(ref)?.path === file);
  for (const el of entryInfo.get(file)?.els || []) el.classList.toggle('kiln-modified', any);
}

/**
 * A field of an entry that the page does not show (a draft mark, an order,
 * a description), registered so it can be staged and published like any
 * other. `value` is what the file holds now (undefined: the file does not
 * have it, and the edit adds it).
 */
function hiddenField(file, name, type, value) {
  const c = entryCollection(file);
  const ref = `${file}#/frontmatter/${name}${type || c ? '?' : ''}${[type && `type=${type}`, c && `c=${c}`].filter(Boolean).join('&')}`;
  if (!state.sourceFields.has(ref)) {
    const shown = value === undefined ? '' : String(value);
    state.sourceFields.set(ref, { parsed: parseSourceRef(ref), els: [], shown: [], boot: shown, hidden: true, ...(value !== undefined && { read: value }) });
    state.sourceBase.set(ref, shown);
  }
  return ref;
}

/** Stage a hidden field: the value, a line for the publish sheet, and `add` when the file does not have it yet. */
function stageHidden(file, name, type, now, value, note) {
  const ref = hiddenField(file, name, type, now);
  if (now !== undefined && String(now) === String(value)) stageSourcePending(ref, null);
  else stageSourcePending(ref, { value: type === 'boolean' || type === 'number' ? String(value) : value, note, ...(now === undefined && { add: true }) });
  markEntry(file);
  return ref;
}

/** An entry's fields now, read through the worker: { fields, format } (cached for this page while nothing changes it). */
const entryRead = new Map();
async function readEntry(file, { fresh = false } = {}) {
  if (!fresh && entryRead.has(file)) return entryRead.get(file);
  const p = entryCall('/source/fields', { file }).then(r => ({ fields: r.fields || {}, format: r.format, body: r.body || '' }));
  entryRead.set(file, p);
  p.catch(() => entryRead.delete(file));
  return p;
}

/** The value a hidden field of `file` will have: staged, else the file's. */
function entryValue(file, name, fields) {
  for (const [ref, v] of state.pendingSource) {
    const pr = parseSourceRef(ref);
    if (pr?.path === file && pr.pointer.join('/') === `frontmatter/${name}`) {
      return pr.type === 'boolean' ? v.value === 'true' || v.value === true : pr.type === 'number' ? Number(v.value) : v.value;
    }
  }
  return fields[name];
}

/** The site's way of marking drafts, and its order field, for one collection. */
async function entryRules(collection, seen = []) {
  await loadSiteSchema();
  const doc = state.siteSchema;
  return { draft: draftRule({ doc, collection, cfg, seen }), order: orderRule({ doc, collection, cfg, seen }) };
}

/** The editor's box for one entry: what it is, and what can be done with it. */
async function openEntryPanel(file) {
  if (sourceActive) commitSourceEdit({ away: true });
  const title = entryTitle(file);
  const m = modal(`
    <h3>${escapeHtml(title)}</h3>
    <p class="kiln-dim" id="kiln-en-state">Reading this entry…</p>
    <div class="kiln-entry-acts" id="kiln-en-acts"></div>
    <p class="kiln-np-step" id="kiln-en-said" role="status"></p>`);
  m.classList.add('kiln-keeps-edit');
  const say = (t) => { m.querySelector('#kiln-en-said').textContent = t; };
  let read;
  try { read = await readEntry(file); }
  catch (err) { m.querySelector('#kiln-en-state').textContent = stopped(err) || 'This entry could not be read just now. Close this and try again.'; return; }
  if (!m.isConnected) return;
  const collection = entryCollection(file);
  const rules = await entryRules(collection, Object.keys(read.fields));
  const draft = rules.draft && isDraft(rules.draft, { [rules.draft.name]: entryValue(file, rules.draft.name, read.fields) });
  const scheduled = await entrySchedules(file);
  m.querySelector('#kiln-en-state').textContent = [
    rules.draft ? (draft ? 'A draft: it is not on the site.' : 'On the site.') : '',
    scheduled.length ? `Goes on the site ${new Date(scheduled[0].at).toLocaleString()}.` : '',
    mode === 'admin' ? `File: ${file}` : '',
  ].filter(Boolean).join(' ');
  const acts = m.querySelector('#kiln-en-acts');
  const add = (label, fn, cls = 'kiln-btn-ghost') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.onclick = fn;
    acts.append(b);
    return b;
  };
  if (rules.draft) {
    const now = read.fields[rules.draft.name];
    add(draft ? 'Put it on the site' : 'Make it a draft', () => {
      const value = draft ? !rules.draft.value : rules.draft.value;
      stageHidden(file, rules.draft.name, 'boolean', now, value, draft ? 'Goes on the site.' : 'Becomes a draft: it comes off the site.');
      m._kilnClose();
      setStatus(draft ? 'It goes on the site when you publish.' : 'It comes off the site when you publish.', 'saved');
    });
    if (draft && hasFeature('schedule')) add('Put it on the site later…', () => scheduleEntry(file, title, rules.draft, m));
  }
  if (rules.order) {
    const same = [...entryInfo.values()].filter(e => e.collection === collection && e.els.length);
    const at = same.findIndex(e => e.file === file);
    if (same.length > 1 && at !== -1) {
      const move = async (step) => {
        say('Reading the order…');
        let list;
        try { list = await Promise.all(same.map(async e => ({ file: e.file, order: entryValue(e.file, rules.order, (await readEntry(e.file)).fields) }))); }
        catch (err) { say(stopped(err) || 'The order could not be read just now. Try again in a moment.'); return; }
        const plan = moveEntry(list, at, step);
        if (!plan.length) { say(step < 0 ? 'It is first already.' : 'It is last already.'); return; }
        for (const p of plan) {
          const was = (await readEntry(p.file)).fields[rules.order];
          stageHidden(p.file, rules.order, 'number', was, p.value, 'Moved in the list.');
        }
        // The page shows the new order at once.
        const a = same[at].els[0], b = same[at + step]?.els[0];
        if (a && b && a.parentNode === b.parentNode) { if (step < 0) b.before(a); else b.after(a); }
        m._kilnClose();
        setStatus('The new order is published when you publish.', 'saved');
      };
      if (at > 0) add('Move up', () => move(-1));
      if (at < same.length - 1) add('Move down', () => move(1));
    }
  }
  if (hasFeature('newpost')) add('Copy…', () => newEntryPanel({ collection, copyOf: file, title }));
  if (hasFeature('history')) add('History', () => sourceHistoryPanel(file));
  if (hasFeature('newpost')) add('Remove…', async () => {
    if (!(await askFirst(modal, ownDialogCopy('remove-entry', { title, path: file })))) return;
    if (m.isConnected) m._kilnClose();
    setStatus('Removing…', 'saving');
    try {
      const r = await whileSending(() => entryCall('/source/remove', { file }));
      for (const el of entryInfo.get(file)?.els || []) el.classList.add('kiln-entry-removed');
      entryRead.delete(file);
      // What still waited for this file (its new place in the list, a word) went with it: publishing it would fail.
      for (const [ref, e] of [...state.pendingSource]) if (parseSourceRef(ref)?.path === file) { swapUpload(e); state.pendingSource.delete(ref); syncSourceDom(ref); }
      markEntry(file);
      refreshPublishButton();
      const committed = [{ file, sha: r.commit.sha, parent: r.commit.parent, refs: [] }];
      rememberBuild(committed);
      watchSourceBuild(committed);
    } catch (err) {
      setStatus(stopped(err, 'removed') || notDone('It was not removed.', err), 'error');
    }
  }, 'kiln-btn-ghost kiln-btn-danger');
}

/** The schedules that will publish edits to `file`, soonest first. */
async function entrySchedules(file) {
  if (!hasFeature('schedule')) return [];
  try {
    const data = await ask(`/schedules?repo=${encodeURIComponent(cfg.repo)}`);
    return (data.schedules || []).filter(s => s.kind === 'source' && s.path === file);
  } catch { return []; }
}

/** "Put it on the site later…": the draft mark taken off at the time picked, by the worker's scheduler. */
function scheduleEntry(file, title, rule, over) {
  over?._kilnClose?.();
  const inOneHour = new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const m = modal(`
    <h3>Put “${escapeHtml(title)}” on the site later</h3>
    <p class="kiln-dim">Kiln takes off its draft mark at the time you pick, give or take five minutes, and the site rebuilds with it.</p>
    <label>On the site from <input type="datetime-local" id="kiln-es-at" value="${inOneHour}"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-es-go">Schedule</button>
    </div>
    <p class="kiln-np-step" id="kiln-es-said" role="status"></p>`);
  m.querySelector('#kiln-es-go').onclick = async () => {
    const at = m.querySelector('#kiln-es-at').value;
    const said = m.querySelector('#kiln-es-said');
    if (!at) return;
    if (!canWaitUntil(at)) { said.textContent = PICK_A_TIME; return; }
    const go = m.querySelector('#kiln-es-go');
    go.disabled = true;   // a second press would make a second schedule
    said.textContent = 'Scheduling…';
    try {
      const data = await whileSending(() => ask('/schedule', { method: 'POST', body: { repo: cfg.repo, branch: cfg.branch || 'main', at: new Date(at).toISOString(),
        desc: `${title} goes on the site`,
        source: { adapter: cfg.adapter || 'astro', file, edits: [{ pointer: `/frontmatter/${rule.name}`, value: !rule.value, type: 'boolean', add: true }] } } }));
      said.textContent = `Scheduled: it goes on the site ${new Date(data.at).toLocaleString()}. You can close this.`;
    } catch (err) {
      go.disabled = false;
      said.textContent = stopped(err, 'scheduled') || notDone('Nothing was scheduled.', err);
    }
  };
}

/**
 * The editor's own box for a new entry, or a copy of one: the fields the
 * collection needs, and whether it starts as a draft. The file is named
 * from the title, never over a file that is there.
 */
async function newEntryPanel({ collection = null, copyOf = null, title = '' } = {}) {
  if (sourceActive) commitSourceEdit({ away: true });
  const cols = [...(state.sourceCollections?.values() || [])];
  const col = (collection && state.sourceCollections.get(collection)) || cols[0];
  if (!col) { setStatus('This page shows no collection Kiln can add an entry to.', 'idle', { hold: 9000 }); return; }
  await loadSiteSchema();
  const doc = state.siteSchema;
  const rules = await entryRules(col.name);
  const pictures = [...(state.sourceFields?.values() || [])].filter(f => f.parsed.type === 'image' && f.parsed.pointer.length === 2).map(f => f.parsed.pointer[1]);
  const form = copyOf ? { fields: [{ name: 'title', label: 'Title', kind: 'text', required: true }], cannot: [] }
    : entryForm(doc, col.name, { skip: rules.draft ? [rules.draft.name] : [], pictures });
  const input = (f) => {
    const id = `kiln-ne-${f.name}`;
    if (f.kind === 'choice') return `<label>${escapeHtml(f.label)} <select id="${id}" data-name="${escapeHtml(f.name)}">${f.options.map(o => `<option>${escapeHtml(o)}</option>`).join('')}</select></label>`;
    if (f.kind === 'yesno') return `<label class="kiln-check"><input type="checkbox" id="${id}" data-name="${escapeHtml(f.name)}"> ${escapeHtml(f.label)}</label>`;
    const type = f.kind === 'date' ? 'date' : f.kind === 'number' ? 'number' : 'text';
    const value = f.name === 'title' && title ? (copyOf ? `${title} (copy)` : title) : '';
    return `<label>${escapeHtml(f.label)}${f.kind === 'list' ? ' <small>(separated by commas)</small>' : ''}
      <input type="${type}" id="${id}" data-name="${escapeHtml(f.name)}" value="${escapeHtml(value)}"${f.max ? ` maxlength="${f.max}"` : ''}${f.kind === 'url' ? ' placeholder="https://…"' : ''}></label>`;
  };
  const m = modal(`
    <h3>${copyOf ? `Copy “${escapeHtml(title)}”` : 'New entry'}</h3>
    ${!copyOf && cols.length > 1 ? `<label>Add it to <select id="kiln-ne-col">${cols.map(c => `<option value="${escapeHtml(c.name)}"${c === col ? ' selected' : ''}>${escapeHtml(readableName(c.name))}</option>`).join('')}</select></label>` : ''}
    ${form.cannot.length ? `<p class="kiln-dim">${escapeHtml(cannotSentence(form.cannot))}</p>` : form.fields.map(input).join('')}
    ${rules.draft && !form.cannot.length ? '<label class="kiln-check"><input type="checkbox" id="kiln-ne-draft" checked> Start it as a draft, not on the site yet</label>' : ''}
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      ${form.cannot.length ? '' : `<button class="kiln-btn-publish" id="kiln-ne-go">${copyOf ? 'Make the copy' : 'Add it'}</button>`}
    </div>
    <p class="kiln-np-step" id="kiln-ne-said" role="status"></p>`);
  m.classList.add('kiln-keeps-edit');
  const colSel = m.querySelector('#kiln-ne-col');
  if (colSel) colSel.onchange = () => newEntryPanel({ collection: colSel.value, title: m.querySelector('#kiln-ne-title')?.value || '' });
  m.querySelector('input,select')?.focus();
  const go = m.querySelector('#kiln-ne-go');
  if (!go) return;
  go.onclick = async () => {
    const said = m.querySelector('#kiln-ne-said');
    const typed = {};
    for (const el of m.querySelectorAll('[data-name]')) typed[el.dataset.name] = el.type === 'checkbox' ? String(el.checked) : el.value;
    const v = entryValues(form, typed, { doc, collection: col.name });
    if (v.problem) { said.textContent = v.problem.sentence; m.querySelector(`#kiln-ne-${CSS.escape(v.problem.name)}`)?.focus(); return; }
    const fields = { ...v.fields };
    const asDraft = !!m.querySelector('#kiln-ne-draft')?.checked;
    if (rules.draft && (asDraft || copyOf)) fields[rules.draft.name] = asDraft ? rules.draft.value : !rules.draft.value;
    go.disabled = true;
    said.textContent = copyOf ? 'Making the copy…' : 'Adding it…';
    const taken = new Set(col.files);
    for (let tries = 0; tries < 6; tries++) {
      const file = entryFileName(fields.title || 'entry', { folder: copyOf ? copyOf.split('/').slice(0, -1).join('/') : col.folder, ext: copyOf ? (/\.[^./]+$/.exec(copyOf) || ['.md'])[0] : col.ext, taken });
      try {
        const r = await whileSending(() => entryCall('/source/create', { file, fields, ...(copyOf && { copyOf }) }));
        col.files.push(r.file);
        (col.made ||= []).push(r.file);
        m._kilnClose();
        const committed = [{ file: r.file, sha: r.commit.sha, parent: r.commit.parent, refs: [], created: true }];
        rememberBuild(committed);
        watchSourceBuild(committed);
        setStatus(asDraft ? `Added “${fields.title}” as a draft. Find it in Entries & drafts to put it on the site.` : `Added “${fields.title}”. It shows on the site once the site has rebuilt.`, 'saving', { hold: 9000 });
        return;
      } catch (err) {
        if (err.status === 409) { taken.add(file); continue; }
        go.disabled = false;
        said.textContent = stopped(err, copyOf ? 'created' : 'added') || notDone(copyOf ? 'The copy was not made.' : 'The entry was not added.', err);
        return;
      }
    }
    go.disabled = false;
    said.textContent = 'Every name Kiln tried for this entry is taken. Change the title a little and try again.';
  };
}

/** "Entries & drafts": a collection's entries, drafts first, each opening its own box. */
async function entriesPanel(collection = null) {
  const cols = [...(state.sourceCollections?.values() || [])];
  const col = (collection && state.sourceCollections.get(collection)) || cols[0];
  if (!col) { setStatus('This page shows no collection of entries.', 'idle', { hold: 9000 }); return; }
  const m = modal(`
    <h3>Entries &amp; drafts</h3>
    ${cols.length > 1 ? `<label>Collection <select id="kiln-el-col">${cols.map(c => `<option value="${escapeHtml(c.name)}"${c === col ? ' selected' : ''}>${escapeHtml(readableName(c.name))}</option>`).join('')}</select></label>` : ''}
    <div class="kiln-modal-actions" style="justify-content:flex-start">${hasFeature('newpost') ? '<button class="kiln-btn-publish" id="kiln-el-new">＋ Add an entry</button>' : ''}</div>
    <div id="kiln-el-list" class="kiln-inv-list">Reading the entries…</div>`);
  m.classList.add('kiln-keeps-edit');
  const sel = m.querySelector('#kiln-el-col');
  if (sel) sel.onchange = () => entriesPanel(sel.value);
  const nb = m.querySelector('#kiln-el-new');
  if (nb) nb.onclick = () => newEntryPanel({ collection: col.name });
  const list = m.querySelector('#kiln-el-list');
  let files;
  try {
    const tree = await state.gh.request('GET', `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch || 'main')}?recursive=1`);
    const pre = col.folder ? `${col.folder}/` : '';
    files = entryOrder((tree.tree || []).filter(t => t.type === 'blob' && t.path.startsWith(pre) && /\.(md|mdx|markdown)$/i.test(t.path)).map(t => t.path), col.made);
  } catch (err) { list.textContent = stopped(err) || 'The entries could not be read just now. Try again in a moment.'; return; }
  if (!files.length) { list.textContent = 'There are no entries in this collection yet.'; return; }
  list.textContent = '';
  const more = document.createElement('button');
  more.className = 'kiln-btn-ghost';
  more.onclick = () => showEntries();
  let from = 0;
  // A long collection comes in parts: each entry's file is read for its title and its draft mark.
  const showEntries = async () => {
    const part = files.slice(from, from + 60);
    more.disabled = true;
    more.textContent = 'Reading the entries…';
    list.append(more);
    const read = [];
    for (let i = 0; i < part.length; i += 6) {
      read.push(...await Promise.all(part.slice(i, i + 6).map(f => readEntry(f).then(r => ({ file: f, fields: r.fields })).catch(() => ({ file: f, fields: {} })))));
      if (!m.isConnected) return;
    }
    from += part.length;
    const rules = await entryRules(col.name, [...new Set(read.flatMap(r => Object.keys(r.fields)))]);
    read.sort((a, b) => Number(isDraft(rules.draft, b.fields)) - Number(isDraft(rules.draft, a.fields)) || String(a.fields.title || a.file).localeCompare(String(b.fields.title || b.file)));
    more.remove();
    for (const r of read) {
      const row = document.createElement('div');
      row.className = 'kiln-inv-row';
      const name = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = String(r.fields.title || readableName(r.file.split('/').pop().replace(/\.[^.]+$/, '')));
      const small = document.createElement('small');
      small.textContent = rules.draft ? (isDraft(rules.draft, r.fields) ? 'Draft' : 'On the site') : r.file.split('/').pop();
      name.append(strong, small);
      const open = document.createElement('button');
      open.className = 'kiln-btn-ghost';
      open.textContent = 'Open';
      open.onclick = () => openEntryPanel(r.file);
      row.append(name, open);
      list.append(row);
    }
    if (from < files.length) {
      more.disabled = false;
      more.textContent = `Show more (${files.length - from} left)`;
      list.append(more);
    }
  };
  await showEntries();
}

/** History for a page built from content files: each file's versions, a preview, and a way back. */
async function sourceHistoryPanel(file = null) {
  const files = [...new Set([state.pageEntry?.file, ...entryInfo.keys(), ...[...(state.sourceFields?.values() || [])].map(f => f.parsed.path)].filter(Boolean))];
  const current = file || files[0];
  if (!current) {
    modal(`<h3>History</h3><p class="kiln-dim">Nothing on this page comes from a file Kiln can show the history of.</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  const label = (f) => `${entryTitle(f)}${mode === 'admin' ? ` (${f})` : ''}`;
  const m = modal(`
    <h3>History</h3>
    <p class="kiln-dim">Every publish saves a version of the file. <strong>Preview</strong> shows a version; <strong>Go back to this</strong> puts the file back as it was then, and the site rebuilds.</p>
    ${files.length > 1 ? `<label>Of <select id="kiln-sh-file">${files.map(f => `<option value="${escapeHtml(f)}"${f === current ? ' selected' : ''}>${escapeHtml(label(f))}</option>`).join('')}</select></label>` : ''}
    <div id="kiln-sh-list" class="kiln-inv-list">Reading the history…</div>
    <div id="kiln-sh-gone"></div>
    <p class="kiln-np-step" id="kiln-sh-said" role="status"></p>`);
  m.classList.add('kiln-keeps-edit');
  const sel = m.querySelector('#kiln-sh-file');
  if (sel) sel.onchange = () => sourceHistoryPanel(sel.value);
  const list = m.querySelector('#kiln-sh-list');
  const said = m.querySelector('#kiln-sh-said');
  const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const goBack = async (f, sha, at, wording = 'go-back') => {
    if (!(await askFirst(modal, ownDialogCopy(wording, { path: f, when: at })))) return;
    if (m.isConnected) m._kilnClose();
    setStatus('Going back…', 'saving');
    try {
      const r = await whileSending(() => entryCall('/source/revert', { file: f, toSha: sha }));
      entryRead.delete(f);
      if (r.lists_kept) showListStayed();
      if (r.unchanged) { setStatus(r.lists_kept ? 'Nothing was put back.' : 'The file is already as it was then.', 'idle'); return; }
      const committed = [{ file: f, sha: r.commit.sha, parent: r.commit.parent, refs: [] }];
      rememberBuild(committed);
      watchSourceBuild(committed);
    } catch (err) {
      setStatus(stopped(err, 'changed') || notDone('That version was not put back.', err), 'error');
    }
  };
  let versions;
  try { versions = (await entryCall('/source/history', { file: current })).versions || []; }
  catch (err) { list.textContent = stopped(err) || 'The history could not be read just now. Try again in a moment.'; return; }
  list.textContent = versions.length ? '' : 'No versions yet.';
  versions.forEach((v, i) => {
    const row = document.createElement('div');
    row.className = 'kiln-inv-row kiln-hist-row';
    const name = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = versionWords(v.what);
    const small = document.createElement('small');
    small.textContent = [i === 0 ? 'now' : '', when(v.when), v.who].filter(Boolean).join(' · ');
    name.append(strong, small);
    const acts = document.createElement('span');
    acts.className = 'kiln-hist-acts';
    const btn = (text, fn) => { const b = document.createElement('button'); b.className = 'kiln-btn-ghost'; b.textContent = text; b.onclick = fn; acts.append(b); };
    const removed = /^Kiln: remove /.test(v.what);
    if (removed) btn('Bring it back', () => goBack(current, v.parent, when(v.when) ? `before ${when(v.when)}` : 'before it was removed'));
    else {
      btn('Preview', () => previewVersion(current, v, () => goBack(current, v.sha, when(v.when))));
      if (i > 0) btn('Go back to this', () => goBack(current, v.sha, when(v.when)));
    }
    row.append(name, acts);
    list.append(row);
  });
  // Entries removed from this page's collections: brought back from their last version.
  const gone = m.querySelector('#kiln-sh-gone');
  for (const c of state.sourceCollections?.values() || []) {
    let vs = [];
    try { vs = (await entryCall('/source/history', { folder: c.folder })).versions || []; } catch { continue; }
    const removed = vs.filter(v => /^Kiln: remove /.test(v.what)).slice(0, 5);
    if (!removed.length || !m.isConnected) continue;
    const h = document.createElement('h4');
    h.textContent = `Removed from ${readableName(c.name)}`;
    gone.append(h);
    for (const v of removed) {
      const f = v.what.replace(/^Kiln: remove /, '');
      const row = document.createElement('div');
      row.className = 'kiln-inv-row';
      const name = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = readableName(f.split('/').pop().replace(/\.[^.]+$/, ''));
      const small = document.createElement('small');
      small.textContent = [when(v.when), v.who].filter(Boolean).join(' · ');
      name.append(strong, small);
      const b = document.createElement('button');
      b.className = 'kiln-btn-ghost';
      b.textContent = 'Bring it back';
      b.onclick = () => goBack(f, v.parent, `before ${when(v.when)}`);
      row.append(name, b);
      gone.append(row);
    }
  }
  said.textContent = '';
}

/** How many versions of an app's words file are read at a time, each a request. */
const TEXT_VERSIONS = 8;

/**
 * One text of an app, version by version, out of the file that holds it. An
 * earlier one is put on the page as an edit, and goes out like any other.
 */
async function textHistoryPanel(ref) {
  if (sourceActive) commitSourceEdit({ away: true });
  const { parsed } = state.sourceFields.get(ref);
  const m = modal(`<h3>History of this text</h3><div id="kiln-th" class="kiln-inv-list">Loading…</div>`);
  const box = m.querySelector('#kiln-th');
  const rows = [];
  const row = (words, small, button, run) => {
    const r = document.createElement('div');
    r.className = 'kiln-inv-row';
    r.innerHTML = `<span><span class="kiln-hist-prev">${escapeHtml(words.slice(0, 80)) || '<em>(empty)</em>'}</span><small>${small}</small></span>`
      + (button ? `<button class="kiln-btn-ghost">${UNDO_ICON} ${button}</button>` : '');
    if (button) r.querySelector('button').onclick = () => { m._kilnClose(); run(); };
    box.append(r);
  };
  const back = (words) => {
    stageSourcePending(ref, words === state.sourceBase.get(ref) ? null : words);
    setStatus('The earlier words are on the page. They are not published yet.', 'saved', { hold: 9000 });
  };
  const draw = () => {
    box.textContent = '';
    const waiting = state.pendingSource.get(ref);
    if (waiting) row(waiting.value, 'your unpublished edit', 'Undo this', () => stageSourcePending(ref, null));
    rows.forEach(({ c, v }, i) => row(v, `${i === 0 ? '<b class="kiln-hist-live">now</b> · ' : ''}${escapeHtml([c.when && new Date(c.when).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), c.who].filter(Boolean).join(' · '))}`,
      i ? 'Go back to this' : rows.length > 1 ? 'Undo this change' : '', () => back(i ? v : rows[1].v)));
    if (!box.children.length) box.textContent = 'No versions yet.';
  };
  try {
    const versions = (await entryCall('/source/history', { file: parsed.path })).versions || [];
    let next = 0;
    const load = async () => {
      const some = versions.slice(next, next + TEXT_VERSIONS);
      const read = await Promise.all(some.map(c => entryCall('/source/fields', { file: parsed.path, at: c.sha }).then(r => r.fields?.[placeName(parsed.pointer)])
        .catch((err) => { if (err.status === 404 || err.status === 422) return undefined; throw err; })));   // the file was not there then
      next += some.length;
      addPartRows(rows, some.map((c, i) => ({ c, v: read[i] })));
      if (m.isConnected) draw();
      return next < versions.length;
    };
    if (await load()) box.after(olderVersionsControl(load, FIRST_OF_PART).el);
  } catch (err) { box.textContent = stopped(err) || notDone('The history could not be read.', err); }
}

/** One version of a content file, read whole: its fields and its text, and a way back to it. */
async function previewVersion(file, v, back) {
  const m = modal(`<h3>${escapeHtml(versionWords(v.what))}</h3><p class="kiln-dim" id="kiln-pv-state">Reading this version…</p>
    <div id="kiln-pv"></div>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button><button class="kiln-btn-publish" id="kiln-pv-back">Go back to this</button></div>`, { over: true });
  m.classList.add('kiln-keeps-edit');
  m.querySelector('#kiln-pv-back').onclick = () => { m._kilnClose(); back(); };
  let r;
  try { r = await entryCall('/source/fields', { file, at: v.sha }); }
  catch (err) { m.querySelector('#kiln-pv-state').textContent = stopped(err) || 'This version could not be read just now. Try again in a moment.'; return; }
  m.querySelector('#kiln-pv-state').textContent = `${v.when ? new Date(v.when).toLocaleString() : ''}${v.who ? ` · ${v.who}` : ''}`;
  const box = m.querySelector('#kiln-pv');
  const dl = document.createElement('dl');
  dl.className = 'kiln-pv-fields';
  for (const [k, val] of Object.entries(r.fields || {})) {
    const at = isWordsFile(file) ? k.split(' ').map(x => (/^\d+$/.test(x) ? String(x - 1) : x)) : [], place = placeLabel(at);
    const dt = document.createElement('dt'); dt.textContent = place || readableName(k);
    const dd = document.createElement('dd'); dd.textContent = place ? placeSays(placeKind(at), val) : Array.isArray(val) ? val.join(', ') : String(val);
    dl.append(dt, dd);
  }
  const pre = document.createElement('pre');
  pre.className = 'kiln-pv-text';
  pre.textContent = String(r.body || '').trim().slice(0, 4000) || '(no text)';
  box.append(dl);
  if (r.body || !isWordsFile(file)) box.append(pre);   // an app's words are all in the list
}

/** Page settings for a page built from an entry: its title, description and social picture, from the entry's front matter. */
async function sourcePageSettings() {
  const pe = state.pageEntry;
  if (!pe) {
    modal(`<h3>Page settings</h3><p class="kiln-dim">This page’s title and description come from the site’s own files, so they can’t be changed here. Ask the site’s owner.</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  const m = modal(`<h3>Page settings</h3><p class="kiln-dim" id="kiln-sp-state">Reading this page’s entry…</p><div id="kiln-sp-form"></div>`);
  m.classList.add('kiln-keeps-edit');
  let read;
  try { read = await readEntry(pe.file); }
  catch (err) { m.querySelector('#kiln-sp-state').textContent = stopped(err) || 'This page’s entry could not be read just now. Try again in a moment.'; return; }
  await loadSiteSchema();
  const props = Object.keys(state.siteSchema?.collections?.[pe.collection]?.properties || {});
  const has = (n) => Object.hasOwn(read.fields, n) || props.includes(n);
  const descField = ['description', 'summary', 'excerpt'].find(has) || null;
  const picField = ['image', 'ogImage', 'socialImage', 'cover', 'heroImage'].find(has) || null;
  const val = (n) => String(entryValue(pe.file, n, read.fields) ?? '');
  const parsedOf = (n) => parseSourceRef(`${pe.file}#/frontmatter/${n}${pe.collection ? `?c=${pe.collection}` : ''}`);
  const target = picField ? pictureTarget({ file: pe.file, value: read.fields[picField] ?? '', paths: mode === 'editor' ? (state.scope?.paths || null) : null, field: sourceSchema(parsedOf(picField)) }) : null;
  m.querySelector('#kiln-sp-state').textContent = 'These go with the page in search results and when it is shared.';
  m.querySelector('#kiln-sp-form').innerHTML = `
    <label>Title <input type="text" id="kiln-sp-title" value="${escapeHtml(val('title'))}"></label>
    ${descField ? `<label>Description <textarea id="kiln-sp-desc" rows="3">${escapeHtml(val(descField))}</textarea></label>` : '<p class="kiln-dim">This collection has no description field.</p>'}
    ${picField ? `<div class="kiln-sp-pic"><span>Social picture: <strong id="kiln-sp-picname">${escapeHtml(pictureName(val(picField)) || 'none')}</strong></span>
      <button class="kiln-btn-ghost" id="kiln-sp-pick" type="button">Replace picture…</button></div>` : ''}
    ${lookHtml()}
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Cancel</button><button class="kiln-btn-publish" id="kiln-sp-go">Publish</button></div>
    <p class="kiln-np-step" id="kiln-sp-said" role="status"></p>`;
  const said = m.querySelector('#kiln-sp-said');
  let picture = null;   // { value, path, display } once one is chosen
  // What the site's own template made of the entry: its title with the site's name, and the picture it takes.
  const inHead = (q, at) => document.querySelector(`head ${q}`)?.getAttribute(at) || '';
  const seen = { ...lookedAt(inHead('link[rel~="canonical"]', 'href')), hidden: hidesPage(inHead('meta[name="robots" i]', 'content')) };
  const look = () => drawLook(m, { ...seen, title: titleBeside(document.title, val('title'), m.querySelector('#kiln-sp-title').value.trim()),
    description: m.querySelector('#kiln-sp-desc')?.value ?? inHead('meta[name="description"]', 'content'), picture: picture?.display || shownPicture(inHead('meta[property="og:image"]', 'content')) });
  look();
  m.addEventListener('input', look);
  const pick = m.querySelector('#kiln-sp-pick');
  if (pick) pick.onclick = () => {
    if (!target?.place) { said.textContent = target?.sentence || placeSentence('empty'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const made = input.files[0] && await sitePicture(input.files[0], pe.file, target.place);
      if (!made) return;
      picture = made;
      m.querySelector('#kiln-sp-picname').textContent = pictureName(made.value);
      look();
      setStatus('', 'idle');
    };
    input.click();
  };
  m.querySelector('#kiln-sp-go').onclick = async () => {
    const want = [['title', m.querySelector('#kiln-sp-title').value.trim(), undefined]];
    if (descField) want.push([descField, m.querySelector('#kiln-sp-desc').value.trim(), undefined]);
    if (picture) want.push([picField, picture.value, 'image']);
    const refs = new Set();
    for (const [name, value, type] of want) {
      const was = read.fields[name];
      if (String(was ?? '') === value) continue;
      const no = schemaSays(parsedOf(name), value);
      if (no) { said.textContent = `${readableName(name)}: ${no}`; return; }
      refs.add(stageHidden(pe.file, name, type, was === undefined ? undefined : String(was), value, `${readableName(name)}: ${value || '(empty)'}`));
    }
    if (!refs.size) { said.textContent = 'Nothing changed.'; return; }
    said.textContent = 'Publishing…';
    try { await whileSending(() => commitStagedFiles([...refs].map(r => String(state.pendingSource.get(r)?.value ?? '')).join('\n'), { prune: false })); }
    catch (err) { said.textContent = stopped(err, 'published') || notDone('The settings were not published.', err); return; }
    m._kilnClose();
    entryRead.delete(pe.file);
    await whileSending(() => publishSource('', { only: refs }));
  };
}

/** The floating control for a source field — label, provenance (§10), Done/Revert. */
function renderSourceToolbar(el, ref, parsed) {
  removeToolbar();
  // A link: its address is typed here, beside its words (or alone, when only the address is a field).
  // (An app's text on a phone: the other buttons fill the one row there is, so where it comes from is left out.)
  const link = sourceActive?.link || null;
  const hrefRef = link ? link.ref : el.tagName === 'A' ? (parsed.type === 'url' ? ref : sourceHrefOf.get(el)) : null;
  const tb = document.createElement('div');
  tb.id = 'kiln-toolbar';
  tb.innerHTML = `
    ${TB_GRIP}
    <span class="kiln-tb-label" title="${escapeHtml(parsed.rawPointer)}">${escapeHtml(sourceLabel(parsed).split(' · ')[0])}</span>
    <button class="kiln-tb-fmt kiln-src-where"${reactOn && isMobileEditor() ? ' style="display:none"' : ''} title="${escapeHtml(`${parsed.path}#${parsed.rawPointer}`)}">Where does this come from?</button>
    ${reactOn && pressable(el) ? `<button class="kiln-tb-fmt kiln-src-press" title="Keep this edit and press it, as a visitor does">${pressable(el).matches('a[href]') ? 'Follow the link' : 'Press the button'}</button>` : ''}
    ${hrefRef ? addressBox(link ? places.value(link) : sourceText(hrefRef, el, 'href'), link?.name === 'page') : ''}
    <span class="kiln-tb-gap"></span>
    ${reactFiles() && hasFeature('history') && !sourceActive?.addressOnly ? '<button class="kiln-tb-fmt kiln-src-history" title="Earlier versions of this text">History</button>' : ''}
    <button class="kiln-tb-save" title="Keep this edit (staged for Publish)">Done</button>
    <button class="kiln-tb-cancel" title="Throw away this edit (Esc)">Revert</button>`;
  // Named and walked like the HTML text toolbar: Tab from the box comes here, and from its last button on to the next part (keyOnPart).
  tb.setAttribute('role', 'toolbar');
  tb.setAttribute('aria-label', `Text tools: ${sourceLabel(parsed).split(' · ')[0]}`);
  tb._kilnFor = el;
  tb._kilnLeave = () => commitSourceEdit();
  if (reactOn) insideAppDialog(tb);
  document.body.appendChild(tb);
  positionToolbar(tb, el);
  makeToolbarDraggable(tb);
  tb.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', (e) => e.preventDefault()));
  tb.querySelector('.kiln-src-where').onclick = (e) => {
    e.stopPropagation(); e.preventDefault();
    const span = document.createElement('span');
    span.className = 'kiln-tb-label';
    span.textContent = friendlyRef(parsed);                    // events/e.md → title
    span.title = `${parsed.path}#${parsed.rawPointer}`;
    e.currentTarget.replaceWith(span);
  };
  const past = tb.querySelector('.kiln-src-history');
  if (past) past.onclick = (e) => { e.stopPropagation(); e.preventDefault(); textHistoryPanel(ref); };
  const go = tb.querySelector('.kiln-src-press');
  if (go) go.onclick = (e) => { e.stopPropagation(); e.preventDefault(); commitSourceEdit(); pressReact(el); };
  tb.querySelector('.kiln-tb-save').onclick = (e) => { e.stopPropagation(); commitSourceEdit(); };
  tb.querySelector('.kiln-tb-cancel').onclick = (e) => { e.stopPropagation(); cancelSourceEdit(); };
  const addr = tbAddress();
  if (addr) addr.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commitSourceEdit(); } };
  if (link && !state.sourceBase.has(link.ref)) readAddress(addr, link);
}

/** The box a link's address is typed in. `page`: a link that leads only to pages of the app. */
function addressBox(value, page = false) {
  return `<input class="kiln-href-input" data-act="href" type="text" value="${escapeHtml(value)}"
      placeholder="${page ? '/page' : 'https://… or /page'}" title="Where this link goes" aria-label="Where this link goes" autocomplete="off" autocapitalize="off" spellcheck="false">`;
}

/** An app's link: the box takes typing once the address in the site's file is known. */
async function readAddress(box, link) {
  const what = box.placeholder;
  box.disabled = true;
  box.placeholder = 'Reading the address…';
  try { await places.read(link); }
  catch (err) { console.warn('[kiln] could not read', link.parsed.path, err); box.placeholder = 'The address could not be read'; return; }
  if (!box.isConnected) return;
  box.placeholder = what;
  box.value = places.value(link);
  box.disabled = false;
  if (sourceActive?.addressOnly && sourceActive.link === link) box.focus();
}

/** A dialog of the app closes when something outside it is pressed: a toolbar is not outside it. */
function insideAppDialog(tb) {
  tb.classList.add('kiln-tb-app');
  tb.style.pointerEvents = 'auto';
  for (const t of ['pointerdown', 'mousedown', 'focusin']) tb.addEventListener(t, (e) => e.stopPropagation());
}

/** The address box of the source toolbar, when it has one. */
function tbAddress() {
  return document.querySelector('#kiln-toolbar .kiln-href-input[data-act="href"]');
}

/**
 * Stage (value: string) or un-stage (value: null) a source edit, with one undo
 * entry — the source twin of stagePending.
 */
function stageSourcePending(ref, value, opts = {}) {
  const f = state.sourceFields.get(ref);
  const prev = state.pendingSource.get(ref);
  let step = null;
  if (!opts.noUndo) {
    step = { srcRef: ref, prevEntry: prev ? { ...prev } : undefined };
  }
  if (value === null) {
    state.pendingSource.delete(ref);
    if (step) step.nextEntry = undefined;
  } else {
    const entry = typeof value === 'object' ? { ...value } : { value };
    const type = f?.parsed?.type;
    if (type) entry.type = type;
    // Kept with the edit, because its element may not be there when it is published or brought back: what the
    // words were before, and the page they were changed on.
    if (f?.react) { entry.was = prev?.was ?? String(state.sourceBase.get(ref) ?? ''); entry.page = prev?.page ?? location.pathname; }
    if (f?.attr) entry.drawn = prev?.drawn ?? f.drawn;   // what the page made of the address before
    state.pendingSource.set(ref, entry);
    if (step) step.nextEntry = { ...entry };
  }
  swapUpload(prev, state.pendingSource.get(ref));
  syncSourceDom(ref);
  if (step) {
    if (undoBucket) undoBucket.steps.push(step);
    else pushUndoEntry({ steps: [step] });
  }
  refreshPublishButton();
}

/**
 * Every place that shows `ref` shows the staged words and their marker. With
 * nothing staged it shows what was last saved, or, when nothing has been saved
 * since the page loaded, what that place showed then. A read-only place is
 * never written: its words are not the value (a link's label, a formatted text).
 */
function syncSourceDom(ref) {
  const f = state.sourceFields.get(ref);
  if (!f) return;
  if (f.attr) { places.sync(ref); return; }   // a picture or a link of an app
  const pend = state.pendingSource.get(ref);
  const base = state.sourceBase.get(ref);
  // Descriptions and addresses named beside a picture or a link.
  (f.attrEls || []).forEach((a) => {
    const v = pend ? String(pend.value ?? '') : (base === f.boot ? a.shown : base);
    if (v !== undefined && a.el.getAttribute(a.attr) !== v) a.el.setAttribute(a.attr, v);
    markSourceModified(a.el);
  });
  if (f.picture) {
    // The new picture shows from the moment it is chosen, and after publishing
    // until the site has been built again with it.
    f.els.forEach((el, i) => { showPicture(el, pend?.display ?? f.shownDisplay ?? null, f.pictureWas?.[i]); markSourceModified(el); });
    return;
  }
  if (f.richHtml !== undefined) {
    // A formatted text: the page shows what was typed, as the browser holds it.
    f.els.forEach((el) => {
      if (el === sourceActive?.el || el.classList.contains('kiln-source-locked')) return;
      const html = pend?.html ?? f.richHtml;
      if (el.innerHTML !== html) writeInside(el, html);
      el.classList.toggle('kiln-modified', !!pend);
      el.title = sourceHint(f.parsed);
    });
    return;
  }
  f.els.forEach((el, i) => {
    if (el === sourceActive?.el || el.classList.contains('kiln-source-locked')) return;   // never rewrite under the caret
    const text = pend ? pend.value : (base === f.boot ? f.shown[i] : base);
    if (isAddressLink(el, f.parsed)) {
      if (text !== undefined && el.getAttribute('href') !== text) el.setAttribute('href', text);
    } else {
      const surface = sourceSurface(el, f.parsed);
      if (text !== undefined && surface.textContent !== text) surface.textContent = text;
    }
    markSourceModified(el);
    el.title = sourceHint(f.parsed);
  });
}

/** A picture that waits for Publish goes with the edit that names it: put aside when that edit goes, for Redo, and taken back with it. */
function swapUpload(was, now) {
  const gone = was?.upload, back = now?.upload;
  if (gone && gone !== back && state.pendingBinaries.has(gone)) { putAside.set(gone, state.pendingBinaries.get(gone)); state.pendingBinaries.delete(gone); }
  if (back && !state.pendingBinaries.has(back) && putAside.has(back)) { stageBinary(back, putAside.get(back)); putAside.delete(back); }
}

/** A link whose address is the field (its words are not). */
function isAddressLink(el, parsed) {
  return el.tagName === 'A' && parsed?.type === 'url';
}

/** An element is marked as edited while any field it shows (its words, its picture, its description or address) is staged. */
function markSourceModified(el) {
  const refs = [el.getAttribute(SOURCE_ATTR), sourceAltOf.get(el), sourceHrefOf.get(el)].filter(Boolean);
  el.classList.toggle('kiln-modified', refs.some(r => state.pendingSource.has(r)));
}

/** A field whose edit was not saved keeps its marker, and its hint says why. */
function markSourceFieldIssue(ref, why) {
  const f = state.sourceFields.get(ref);
  if (!f) return;
  for (const el of sourceFieldEls(f)) if (!el.classList.contains('kiln-source-locked')) el.title = `Not saved. ${why}`;
}

/**
 * The bars that tell something and wait for an answer (the failed-build
 * banner, the "not saved" box, the History preview) share one column, so
 * none lies on another. On a wide screen it is at the top. On a phone the top
 * is where the status line is, and each of these used to lie on it there, in
 * a narrow box over the site's own header: the column is above the pencil
 * and its buttons instead, as wide as the screen.
 */
function noticeColumn() {
  let col = document.getElementById('kiln-notices');
  if (!col) {
    col = document.createElement('div');
    col.id = 'kiln-notices';
    document.body.appendChild(col);
  }
  return col;
}

/** Going back in an app's words left a list alone (react.js putBack): said where "not saved" is said. */
function showListStayed() {
  document.getElementById('kiln-srcskip')?.remove();
  const bar = document.createElement('div');
  bar.id = 'kiln-srcskip';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `
    <div class="kiln-srcfail-head"><strong>Part of it stayed as it is.</strong> A list has more or fewer items now than it had then, or a picture or link from then can’t be put back.</div>
    <button class="kiln-btn-ghost" id="kiln-srcskip-x">Got it</button>`;
  noticeColumn().appendChild(bar);
  bar.querySelector('#kiln-srcskip-x').onclick = () => bar.remove();
}

/**
 * What a publish left out, and why, in a box of its own: the status line goes
 * on to say that the site is rebuilding with what WAS saved, and a tooltip on
 * the field is not something a phone can show. Each row goes to its field.
 */
function showNotSaved(list) {
  document.getElementById('kiln-srcskip')?.remove();
  if (!list.length) return;
  const bar = document.createElement('div');
  bar.id = 'kiln-srcskip';
  bar.setAttribute('role', 'status');
  const one = list.length === 1;
  bar.innerHTML = `
    <div class="kiln-srcfail-head"><strong>${one ? 'One change was not saved.' : `${list.length} changes were not saved.`}</strong>
      ${one ? 'It is' : 'They are'} still on the page, outlined in yellow.</div>
    ${list.map((x, i) => `<div class="kiln-srcskip-row"><button type="button" class="kiln-status-link" data-i="${i}">${escapeHtml(x.label)}</button>
      <span>${escapeHtml(x.why)}</span></div>`).join('')}
    <button class="kiln-btn-ghost" id="kiln-srcskip-x">Got it</button>`;
  noticeColumn().appendChild(bar);
  bar.querySelector('#kiln-srcskip-x').onclick = () => bar.remove();
  bar.querySelectorAll('button[data-i]').forEach(btn => {
    btn.onclick = () => {
      const el = sourceFieldEls(state.sourceFields?.get(list[+btn.dataset.i].ref)).find(n => n.isConnected);
      if (!el && reactOn) sayWhereReact(list[+btn.dataset.i].ref);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('kiln-flash');
      setTimeout(() => el.classList.remove('kiln-flash'), 1500);
    };
  });
}

/**
 * Commit staged source edits: group by FILE, POST /source/commit per file
 * SEQUENTIALLY (§5 — one commit per file, each with its own sha guard), retire
 * applied refs (only if unchanged since the snapshot — mid-publish re-edits
 * survive, mirroring publish()), keep skipped refs pending with their reasons
 * (§8.1), then hand the last commit to the §11/§12 build watcher.
 */
async function publishSource(note = '', opts = {}) {
  // All that is staged, or (opts.only) the fields just answered "Use mine".
  const staged = opts.only ? new Map([...state.pendingSource].filter(([ref]) => opts.only.has(ref))) : state.pendingSource;
  if (!staged.size) return;
  const groups = groupSourceEdits(staged,
    { repo: cfg.repo, branch: cfg.branch || 'main', adapter: cfg.adapter || 'astro', was: sourceWas });
  if (!groups.length) return;
  // An invited editor's first publish ends the first-session guide: note what
  // changed now, while the edits are still staged.
  const told = guideWaiting() ? describePublish() : null;
  const snapshot = new Map();
  for (const [ref, v] of staged) snapshot.set(ref, JSON.stringify(v));
  setStatus(saveSummary(staged.size, groups.length), 'saving');
  disablePublish(true);
  document.getElementById('kiln-srcskip')?.remove();
  const committed = [];
  const notSaved = [];       // { ref, label, why } for every edit that stays staged
  const changed = [];        // { ref, theirs }: someone else changed the field; the person is asked which stands
  let anyOk = false;
  let firstFailure = null;   // the first refusal as readFailure takes it: the thrown error
  for (const g of groups) {
    let data = {};
    let failure = null;
    try {
      data = await ask('/source/commit', { method: 'POST', body: g.body });
    } catch (err) {
      // What the worker said, when it answered.
      data = Number.isInteger(err.status) ? (err.data || {}) : {};
      failure = err;
    }
    const skipped = matchSkippedRefs(g, data.skipped);
    // A field someone else changed since the page was built is not "not
    // saved": it is asked about, with both versions, once the rest is done.
    const theirs = changedRefs(g, data.skipped);
    for (const [ref, current] of theirs) { changed.push({ ref, theirs: current }); skipped.delete(ref); }
    if (failure && theirs.size === g.refs.length) continue;   // nothing of this file was refused: all of it waits for an answer
    if (failure) {
      firstFailure = firstFailure || failure;
      // The whole file's batch stays pending. Why, in a sentence: the worker's
      // own refusal when it is one (a file Kiln never changes, a folder this
      // person was not given, a field that is gone), else what any failure says.
      console.warn('[kiln] source commit failed:', g.file, data);
      const whole = refusalSentence(failure.status, data.error);
      for (const ref of g.refs) {
        if (theirs.has(ref)) continue;
        const why = skipped.has(ref) ? skipSentence(skipped.get(ref)) : (whole || whyNot(failure));
        notSaved.push({ ref, label: sourceName(ref), why });
        markSourceFieldIssue(ref, why);
      }
      continue;
    }
    anyOk = true;
    entryRead.delete(g.file);   // an entry's box reads its file again: it has just changed
    const appliedRefs = new Set(matchAppliedRefs(g, data.applied));
    const done = [];
    for (const ref of g.refs) {
      if (!appliedRefs.has(ref)) continue;
      // Retire only if unchanged since the snapshot — same discipline publish()
      // uses so an edit made DURING the commit round-trip is never dropped.
      if (state.pendingSource.has(ref) && JSON.stringify(state.pendingSource.get(ref)) === snapshot.get(ref)) {
        const v = state.pendingSource.get(ref);
        done.push({ ref, value: v.value, was: state.sourceBase.get(ref), ...(v.type && { type: v.type }), ...(v.page && { page: v.page }), ...(v.drawn !== undefined && { drawn: v.drawn }) });
        if (reactOn) reactKeep(ref, v.drawn ?? state.sourceBase.get(ref), v.value);
        state.pendingSource.delete(ref);
        state.sourceTheirs.delete(ref);
        state.sourceBase.set(ref, v.value);   // the committed value is the new baseline
        const rf = state.sourceFields?.get(ref);
        if (v.md && rf) { rf.richRead = v.value; rf.richPrep = null; rf.richHtml = v.html; rf.richWords = v.words; }
        if (rf?.picture) { rf.read = v.value; rf.shownDisplay = v.display; }
        else if (rf?.hidden) rf.read = v.value;
        syncSourceDom(ref);
      }
    }
    for (const [ref, reason] of skipped) {
      console.warn('[kiln] source edit skipped:', ref, reason);
      const why = skipSentence(reason);
      notSaved.push({ ref, label: sourceName(ref), why });
      markSourceFieldIssue(ref, why);
    }
    if (data.commit && !data.unchanged) {
      committed.push({ file: data.file || g.file, sha: data.commit.sha, parent: data.commit.parent, refs: done });
    }
  }
  if (anyOk) {
    // Same publish-boundary rule as the HTML flow: committed edits must not be
    // ⌘Z-able back into the stage.
    forgetEditHistory();
  }
  refreshPublishButton();
  if (!committed.length) {
    // Nothing was saved. An ended sign-in (401) and trouble on the way are
    // told as they are for a page edit: the edits stay staged and saved in
    // this browser. Anything the worker turned away is listed with its reason.
    const f = firstFailure ? readFailure(firstFailure) : null;
    if (f) keptNote = note || '';
    if (f && f.kind === 'ended') stoppedDialog(f, true, noteTyped(note));
    else if (f && f.kind === 'trouble') setStatus(publishTrouble(f, { edits: state.pending.size, source: state.pendingSource.size }), 'error');
    else if (notSaved.length) {
      showNotSaved(notSaved);
      setStatus(notSaved.length === 1 ? 'That was not saved. Your edit is still here.' : 'Those were not saved. Your edits are still here.', 'error');
    } else if (changed.length) setStatus('Nothing was published yet.', 'idle');
    else if (anyOk) setStatus('Nothing changed', 'idle');
    if (changed.length && !(f && (f.kind === 'ended' || f.kind === 'trouble'))) await askTheirsOrMine(changed, note);
    return;
  }
  showNotSaved(notSaved);
  if (told) guidePublished({ ...told, source: true });
  rememberBuild(committed);
  watchSourceBuild(committed);
  if (changed.length) await askTheirsOrMine(changed, note);
}

/**
 * What a field held when this page was read, sent with its edit so the worker
 * does not write over a change someone else made since (source-fields.js
 * readAs). Once the person has chosen their own words over someone else's, it
 * is what the worker said the file holds. After a publish from this page it
 * is what was published.
 */
function sourceWas(ref) {
  if (state.sourceTheirs.has(ref)) return state.sourceTheirs.get(ref);
  const f = state.sourceFields?.get(ref);
  if (!f) return undefined;
  if (f.richRead !== undefined) return f.richRead;
  if (f.read !== undefined) return f.read;   // a picture's path, as read from the file
  const base = state.sourceBase.get(ref);
  // A words file holds the words exactly as they are shown, on this page or not. An edit is held against the words it
  // was made over, never against newer ones the app was built with since: those are somebody's, and are asked about.
  if (f.react) return state.pendingSource.get(ref)?.was ?? base;
  if (base !== f.boot) return readAs([base], f.parsed.type);
  // A read-only place shows something that is not the value (a link's label).
  return readAs(f.els.map((el, i) => (el.classList.contains('kiln-source-locked') ? null : f.shown[i])), f.parsed.type);
}

/**
 * Someone else changed these fields since the page was built, and the worker
 * left the edits out. Each is asked about with both versions in sight. "Keep
 * theirs" drops the edit and shows their words; "Use mine" publishes it in
 * their place, knowingly. Put away without an answer, the edit stays on the
 * page, not published.
 */
async function askTheirsOrMine(changed, note) {
  const mine = new Set();
  let kept = 0, waiting = 0;
  for (const c of changed) {
    const pend = state.pendingSource.get(c.ref);
    if (!pend) continue;
    const kind = reactOn ? kindOfPlace(parseSourceRef(c.ref)) : null, says = (v) => (kind ? placeSays(kind, v) : v);
    const answer = await askWhich(modal, theirsOrMine({ label: sourceName(c.ref), theirs: says(c.theirs), mine: says(pend.value) }));
    if (answer === 'theirs') { keepTheirs(c.ref, c.theirs); kept++; }
    else if (answer === 'mine') { state.sourceTheirs.set(c.ref, c.theirs); mine.add(c.ref); }
    else waiting++;
  }
  refreshPublishButton();
  if (mine.size) return whileSending(() => publishSource(note, { only: mine }));
  if (waiting) setStatus(waiting === 1 ? 'Your edit is still on the page, not published.' : 'Your edits are still on the page, not published.', 'idle', { hold: 9000 });
  else if (kept) setStatus(kept === 1 ? 'Theirs is kept. Your edit was dropped.' : 'Theirs are kept. Your edits were dropped.', 'idle', { hold: 9000 });
}

/** "Keep theirs": the edit is dropped, and the page shows what the file says now. */
function keepTheirs(ref, theirs) {
  const f = state.sourceFields?.get(ref);
  swapUpload(state.pendingSource.get(ref));
  state.pendingSource.delete(ref);
  state.sourceTheirs.delete(ref);
  forgetEditHistory();   // Undo must not bring the dropped edit back as if nobody had been asked
  if (!f) return;
  if (isBody(f.parsed)) {
    // Their text is markdown, and the page can only show it once the site has
    // made a page of it. Until then this place shows the words from before,
    // and takes no edit that would be compared against them.
    syncSourceDom(ref);
    for (const el of f.els) {
      el.classList.remove('kiln-field', 'kiln-modified');
      lockSourceField(el, 'Someone else changed this text. Reload the page to see it once the site has rebuilt.');
    }
    return;
  }
  if (f.react) reactKeep(ref, f.attr ? f.drawn : state.sourceBase.get(ref), theirsText(theirs));
  state.sourceBase.set(ref, theirsText(theirs));
  syncSourceDom(ref);
}

// §11/§12: Saved → Building… → Published ✓ / Build failed ✕ / still-building.
// Poll through the SAME gh path every other editor read uses (admin: direct
// API; invited editor: the worker /gh proxy, which already allowlists commit
// status + deployments). NEVER "Published" on commit success alone.
const SOURCE_POLL_MS = 10000;

/** What the site's host told GitHub about the build of a commit: its status, and its newest deployment's. */
async function buildSignals(sha) {
  let status = null;
  let deployStatuses = null;
  try { status = await state.gh.request('GET', `/repos/${cfg.repo}/commits/${encodeURIComponent(sha)}/status`); } catch { /* keep polling */ }
  try {
    const deployments = await state.gh.request('GET', `/repos/${cfg.repo}/deployments?sha=${encodeURIComponent(sha)}&per_page=1`);
    if (Array.isArray(deployments) && deployments.length) {
      deployStatuses = await state.gh.request('GET', `/repos/${cfg.repo}/deployments/${deployments[0].id}/statuses?per_page=1`);
    }
  } catch { /* keep polling */ }
  return { status, deployStatuses };
}

let sourceWatch = 0;   // the newest watcher: a later publish's build carries the earlier ones

function watchSourceBuild(committed, started = Date.now()) {
  if (reactOn) { watchApp(committed, started); return; }
  const sha = committed[committed.length - 1].sha;   // the LAST commit triggers the build that carries them all
  const mine = ++sourceWatch;
  setStatus(SAVED_BUILDING_COPY, 'saving');
  const tick = async () => {
    if (mine !== sourceWatch) return;
    const { status, deployStatuses } = await buildSignals(sha);
    if (mine !== sourceWatch) return;
    const verdict = resolveBuildState({
      status, deployStatuses, elapsedMs: Date.now() - started, timeoutMs: BUILD_WATCH_MS,
    });
    if (verdict === 'published') { forgetBuild(sha); setStatus('Published ✓', 'saved'); setStatusIdle(); return; }
    if (verdict === 'timeout') { setStatus(STILL_BUILDING_COPY, 'saved'); return; }
    if (verdict === 'failed') { sourceBuildFailedBanner(committed, sha); return; }
    setStatus(SAVED_BUILDING_COPY, 'saving');
    setTimeout(tick, SOURCE_POLL_MS);
  };
  setTimeout(tick, SOURCE_POLL_MS);
}

// A publish to content files, kept in this browser while the site rebuilds
// (source-fields.js buildRecord). The page a reload brings back is the page
// from before the build: without this it shows the old words and says nothing.
const buildsKey = () => `kiln_building:${cfg.repo}`;
function readBuilds() {
  try { return (JSON.parse(localStorage.getItem(buildsKey())) || []).filter(r => buildStanding(r, Date.now(), drawnByReact(cfg) ? APP_KEPT_MS : undefined) !== 'gone'); } catch { return []; }
}
function writeBuilds(list) {
  try { if (list.length) localStorage.setItem(buildsKey(), JSON.stringify(list.slice(-5))); else localStorage.removeItem(buildsKey()); } catch { /* storage blocked: a reload shows the page as built */ }
}
function rememberBuild(committed) {
  if (reactOn) keepSaved(reactSaved, committed);   // its element may be on another page, not seen since this one was loaded
  const rec = buildRecord(committed);
  if (rec) writeBuilds([...readBuilds(), rec]);
}
/** That build is live (and so is every publish before it), or its change was undone. */
function forgetBuild(sha) {
  const list = readBuilds();
  const at = list.find(r => r.sha === sha)?.at ?? 0;
  writeBuilds(list.filter(r => r.at > at));
}

/** After a reload: show what was saved on a page that has not been rebuilt yet, and go on watching the build. */
function resumeSourceBuilds() {
  if (cfg.sandbox) return;
  let waiting = null;
  for (const rec of readBuilds()) {
    const plan = resumePlan(rec, (ref) => (state.sourceFields?.has(ref) ? state.sourceBase.get(ref) : undefined));
    for (const r of plan.show) { state.sourceBase.set(r.ref, r.value); syncSourceDom(r.ref); }
    if (plan.waiting) waiting = rec;
  }
  if (!waiting) return;
  if (buildStanding(waiting) === 'building') watchSourceBuild(waiting.files, waiting.at);
  else setStatus('Your last change is saved. The site has not shown it yet, so this page shows it from this browser.', 'idle', { hold: 12000 });
}

/** Undo after a failed build took a file back: its words are on the page again as an unpublished edit. */
function restageAfterUndo(c) {
  for (const r of c.refs || []) {
    if (reactOn && parseSourceRef(r.ref)) { reactField(r.ref, r.was); reactSaved.delete(r.ref); }   // its element may be on another page of the app
    if (!state.sourceFields?.has(r.ref)) continue;
    state.sourceBase.set(r.ref, r.was);
    if (!state.pendingSource.has(r.ref)) state.pendingSource.set(r.ref, { value: r.value, ...(r.type && { type: r.type }), ...(reactOn && { was: r.was, page: location.pathname }), ...(r.drawn !== undefined && { drawn: r.drawn }) });
    syncSourceDom(r.ref);
  }
  // Nothing of that file is waiting for a build any more.
  writeBuilds(readBuilds().map(rec => ({ ...rec, files: rec.files.filter(f => f.sha !== c.sha) })).filter(rec => rec.files.length));
  refreshPublishButton();
}

/**
 * §12: a failed build blocks EVERYONE's publishes until the bad commit is gone,
 * so the banner offers one-click revert per committed file (POST /source/revert
 * back to that commit's parent). Each row is named by what was changed, and
 * the link to the commit on GitHub is for the owner, who can open it.
 */
function sourceBuildFailedBanner(committed, sha) {
  setStatus(BUILD_FAILED_COPY, 'error');
  document.getElementById('kiln-srcfail')?.remove();
  const bar = document.createElement('div');
  bar.id = 'kiln-srcfail';
  bar.innerHTML = `
    <div class="kiln-srcfail-head"><strong>Build failed.</strong> The site still shows the version from before.
      ${state.kept ? 'Undo your change here.' : mode === 'admin' ? `<a class="kiln-status-link" href="https://github.com/${escapeHtml(cfg.repo)}/commit/${escapeHtml(sha)}"
        target="_blank" rel="noopener">See what happened</a>` : 'Undo your change here, or ask the site’s owner to look.'}</div>
    ${committed.map((c, i) => `<div class="kiln-srcfail-row"><span>${escapeHtml((c.refs || []).length ? c.refs.map(r => sourceName(r.ref)).join(', ') : c.file)}</span>
      <button class="kiln-btn-ghost" data-i="${i}">${UNDO_ICON} Undo this change</button></div>`).join('')}
    <button class="kiln-btn-ghost" id="kiln-srcfail-x">Dismiss</button>`;
  noticeColumn().prepend(bar);   // above what a publish left out, when both are up
  bar.querySelector('#kiln-srcfail-x').onclick = () => bar.remove();
  bar.querySelectorAll('button[data-i]').forEach(btn => {
    btn.onclick = async () => {
      const c = committed[+btn.dataset.i];
      // A new entry is undone by taking it away again; anything else by its version before.
      const body = c.created ? null : revertRequest(c, { repo: cfg.repo, branch: cfg.branch || 'main' });
      if (!body && !c.created) { setStatus('There is no earlier version of that to go back to.', 'error'); return; }
      btn.disabled = true;
      btn.textContent = 'Undoing…';
      try {
        if (c.created) await whileSending(() => entryCall('/source/remove', { file: c.file }));
        else await whileSending(() => ask('/source/revert', { method: 'POST', body }));
        btn.textContent = 'Undone ✓';
        restageAfterUndo(c);
        setStatus('Undone. The site rebuilds without that change, and your edit is back on this page, not published.', 'saved', { hold: 12000 });
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = `${UNDO_ICON} Undo this change`;
        say(err, 'undone', notDone('That change was not undone.', err));
      }
    };
  });
}

// ─── §7.3: the wrong-mode guard ──────────────────────────────────────────────
// An html-mode site whose page file is committed BUILD OUTPUT: editing it is
// silent data loss (the next build erases the commit). Detect once per session
// (root listing → generatorSignals), block with an explanation instead of
// decorating fields. Source-mode sites and pages with provenance never hit it.

const SRC_GUARD_KEY = () => `kiln_srcguard:${cfg.repo}`;

async function wrongModeGuard() {
  if (cfg.sandbox || cfg.mode === 'source') return false;
  if (document.querySelector(`[${SOURCE_ATTR}]`)) return false;
  if (!state.page?.path) return false;
  let sig = null;
  try { sig = JSON.parse(sessionStorage.getItem(SRC_GUARD_KEY())); } catch { /* no cache */ }
  if (!sig || typeof sig !== 'object') {
    try {
      const listing = await state.gh.request('GET', `/repos/${cfg.repo}/contents`);
      const files = (Array.isArray(listing) ? listing : []).map(f => f.type === 'dir' ? `${f.path}/` : f.path);
      const s = generatorSignals(files);
      sig = { gen: s.detected[0]?.displayName || null, id: s.detected[0]?.id || null, builtHtml: s.builtHtml };
    } catch {
      sig = { gen: null, builtHtml: false };   // listing unreachable — never block on a blip
    }
    try { sessionStorage.setItem(SRC_GUARD_KEY(), JSON.stringify(sig)); } catch { /* private mode */ }
  }
  const pageInBuildDir = /^(dist|_site|build|out)\//i.test(state.page.path);
  if (!sig.gen || !(sig.builtHtml || pageInBuildDir)) return false;
  // A cached look from before the generator's id was kept: read it again next time.
  const copy = buildOutputCopy({ path: state.page.path, gen: sig.gen, id: sig.id || String(sig.gen).toLowerCase() });
  modal(`
    <h3>${escapeHtml(copy.title)}</h3>
    ${copy.body.map(p => `<p class="kiln-dim">${escapeHtml(p)}</p>`).join('')}
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Dismiss</button></div>`);
  return true;
}

// ─── Demo sandbox (cfg.sandbox) ───────────────────────────────────────────────
// A private, local-only editing experience: every visitor is auto-signed-in,
// edits live only in their own browser (never committed, never shared), and the
// whole thing resets after 24h. Nothing one visitor types is ever shown to another.

function sandboxStore() {
  try { return JSON.parse(localStorage.getItem(SANDBOX_KEY)) || {}; } catch (e) { return {}; }
}
function sandboxSave(o) {
  try { localStorage.setItem(SANDBOX_KEY, JSON.stringify(o)); return true; }
  catch (e) { return false; }   // out of local space (e.g. many large images)
}
function sandboxPath() { return (location.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '') || '/'); }

function sandboxTTLCheck() {
  const s = sandboxStore();
  if (s._createdAt && Date.now() - s._createdAt > SANDBOX_TTL) sandboxReset();
}

/** Start the demo over: its publishes and drafts, and the unpublished edits saved for any of its pages. */
function sandboxReset() {
  try {
    localStorage.removeItem(SANDBOX_KEY);
    const mine = `kiln_pending:${cfg.repo}:`;
    for (const key of Object.keys(localStorage)) if (key.startsWith(mine)) localStorage.removeItem(key);
  } catch { /* storage blocked: there is nothing kept to clear */ }
}

/** Apply saved field-level edits (small diffs, not whole pages) to the live DOM. */
function applySandboxEdits(edits) {
  for (const key in edits) {
    const v = edits[key];
    // Source-mode fields save under their full ref (path#pointer) with a plain-
    // text value; everything data-cms keyed carries html/attrs as before.
    if (v.text !== undefined && key.includes('#')) {
      let sel = null;
      try { sel = document.querySelector('[data-kiln-source="' + key + '"]'); } catch { sel = null; }
      if (sel) sel.textContent = v.text;
      continue;
    }
    let el = null;
    try { el = document.querySelector('[data-cms="' + key + '"], [data-cms-repeat="' + key + '"], [data-cms-menu="' + key + '"]'); } catch { el = null; }
    if (!el) continue;
    if (v.html !== undefined) {
      if (el.getAttribute('data-cms-repeat') === key) writeBlocks(el, v.html, tidyBlocks);
      else writeInside(el, v.html);   // the elements the page's own animation is running on stay
    }
    if (v.attrs) for (const a in v.attrs) el.setAttribute(a, v.attrs[a]);
  }
}

function restoreSandboxPage() {
  const s = sandboxStore();
  const edits = s.pages && s.pages[sandboxPath()];
  if (edits) applySandboxEdits(edits);
}

/**
 * What the demo guide's last card says about a publish: one edit's text before
 * and after, and the commit message the same publish gets on a real site.
 */
/** The element on the page that a key names: a field, or a list of blocks. */
function elementForKey(key) {
  try { return document.querySelector(`[data-cms="${CSS.escape(key)}"], [data-cms-repeat="${CSS.escape(key)}"]`); } catch { return null; }
}

/**
 * Text the way a person reads it on the page: lay the HTML out in a throwaway
 * copy of the field (same tag, classes and parent, so the site's CSS applies)
 * and take its rendered text. Reading the live element would pick up Kiln's
 * own block controls, and plain textContent runs lines together.
 */
function renderedText(key, html) {
  const el = elementForKey(key);
  const copy = el ? el.cloneNode(false) : document.createElement('div');
  copy.removeAttribute('id');
  copy.innerHTML = html ?? '';
  copy.style.cssText += ';position:absolute!important;left:-99999px!important;top:0!important;opacity:0!important;pointer-events:none!important';
  (el || document.body.lastChild).after(copy);
  const out = copy.innerText;
  copy.remove();
  return out;
}

function describePublish() {
  const text = renderedText;
  let before = '', after = '';
  const html = [...state.pending].find(([, v]) => v.html !== undefined);
  const attr = [...state.pending].find(([, v]) => v.attrs);
  const src = [...state.pendingSource][0];
  if (html) {
    before = text(html[0], state.undoBase.get(html[0]));
    after = text(html[0], html[1].html);
  } else if (src) {
    before = state.sourceBase.get(src[0]) ?? '';
    after = src[1].value;
  } else if (attr) {
    // An image swap or a link change: say what kind of thing changed, not a data: URL.
    const [key, v] = attr;
    const name = ['alt', 'href'].find(a => a in v.attrs);
    before = name ? (state.undoBaseAttrs.get(key)?.[name] ?? '') : 'The old picture';
    after = name ? v.attrs[name] : 'Your new picture';
  }
  const file = pageFileCandidates(location.pathname, cfg.root || '')[0];
  return { before, after, message: editCommitMessage(file, [...flattenPending().map(e => e.key), ...state.pendingSource.keys()]) };
}

function publishSandbox(noteMsg = '', note = '') {
  const told = describePublish();
  if (noteMsg) told.message = noteMsg;
  const s = sandboxStore();
  s._createdAt = s._createdAt || Date.now();
  s.pages = s.pages || {};
  const prevPage = s.pages[sandboxPath()] ? JSON.parse(JSON.stringify(s.pages[sandboxPath()])) : null;
  // The demo's History: this publish, with what each part was before it.
  const entry = state.pending.size ? historyEntry({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(), message: told.message, pending: state.pending, baseHtml: (key) => state.undoBase.get(key), baseAttr: attrBefore }) : null;
  const record = publishRecord({ sandbox: true, prevPage, source: [], historyId: entry?.id });
  for (const [key, v] of state.pending) {
    record.entries.set(key, JSON.stringify(v));
    record.prevBase.set(key, state.undoBase.get(key));
    record.prevBaseAttrs.set(key, state.undoBaseAttrs.get(key));
  }
  for (const [ref, v] of state.pendingSource) record.source.push({ ref, entry: { ...v }, base: state.sourceBase.get(ref) });
  record.source = record.source.map(x => [x.ref, x]);
  const page = s.pages[sandboxPath()] || {};
  for (const [key, v] of state.pending) {
    const cur = page[key] || {};
    if (v.html !== undefined) cur.html = v.html;
    if (v.attrs) cur.attrs = Object.assign(cur.attrs || {}, v.attrs);
    page[key] = cur;
  }
  // Source edits stage + preview locally too — never a network commit (§13).
  for (const [ref, v] of state.pendingSource) page[ref] = { text: v.value };
  s.pages[sandboxPath()] = page;
  if (sandboxWasEmpty) s._asFile = { ...(s._asFile || {}), [sandboxPath()]: 1 };   // stored by this editor: nothing to mend later
  s._published = true;   // the pill keeps the way to get Kiln in sight from now on (syncSandboxLink)
  s.history = s.history || {};
  const earlier = s.history[sandboxPath()];
  if (entry) s.history[sandboxPath()] = withEntry(earlier, entry);
  // No room: the publish matters more than how far back History reaches.
  if (!sandboxSave(s) && entry) { s.history[sandboxPath()] = [entry]; if (!sandboxSave(s)) delete s.history[sandboxPath()]; }
  if (!sandboxSave(s)) {
    // Nothing was kept. The edits stay, and so does the line typed under "What changed?".
    keptNote = note || '';
    setStatus(SANDBOX_FULL, 'error');
    return;   // keep pending edits so the visitor can retry
  }
  keptNote = '';
  for (const [ref, v] of state.pendingSource) state.sourceBase.set(ref, v.value);
  state.pendingSource.clear();
  state.pending.clear();
  // Same publish boundary as a real site: what is published is no longer
  // something Undo can take back off the page.
  for (const [key, v] of Object.entries(page)) {
    if (v.html !== undefined) state.undoBase.set(key, v.html);
    if (v.attrs) state.undoBaseAttrs.set(key, { ...(state.undoBaseAttrs.get(key) || {}), ...v.attrs });
  }
  forgetEditHistory();
  document.querySelectorAll('.kiln-modified').forEach(el => el.classList.remove('kiln-modified'));
  refreshPublishButton();
  offerUndo(record);
  guidePublished(told);
  syncSandboxLink();
  noteSandboxLists();   // what was published is what the demo's "file" says now
}

function renderSandboxBanner() {
  const st = document.createElement('style');
  st.textContent = `
  /* Left-anchored (not centered) so it stays clear of the bottom-RIGHT editor
     status pill and the FAB. Stacked just UNDER the pencil and its buttons,
     toolbars, sheets and dialogs (wherever one of those needs the space, it
     wins) and just over the chrome that scrolls with the page. */
  #kiln-sandbox-banner{position:fixed;left:18px;bottom:18px;z-index:999998;
    display:flex;align-items:center;gap:13px;background:#1c1c28;color:#fff;border-radius:999px;
    padding:9px 9px 9px 18px;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    box-shadow:0 10px 34px rgba(0,0,0,.34);max-width:min(560px,60vw)}
  #kiln-sandbox-banner b{color:#fff}
  #kiln-sandbox-banner button{background:#fff;color:#1c1c28;border:0;border-radius:999px;
    padding:7px 15px;font:600 12px sans-serif;cursor:pointer;white-space:nowrap}
  /* The way to get Kiln. The demo exists to make someone put Kiln on their own
     site, and the card that says so after a first publish does not stay. Once
     the visitor has published and that card has gone, the pill carries the
     link (.kiln-sbx-get) and says less: they know how the demo works by now. */
  #kiln-sandbox-get{display:none;background:#6366f1;color:#fff;border-radius:999px;padding:7px 15px;
    font:600 12px sans-serif;text-decoration:none;white-space:nowrap}
  #kiln-sandbox-get:hover,#kiln-sandbox-get:focus-visible{background:#4f46e5;color:#fff;outline:2px solid #fff;outline-offset:1px}
  #kiln-sandbox-banner.kiln-sbx-get{white-space:nowrap;gap:9px}
  .kiln-sbx-get #kiln-sandbox-get{display:inline-block}
  .kiln-sbx-get .kiln-sbx-more{display:none}
  /* The full sentence needs a wide window; below that the status pill beside the
     pencil would run into it. Keep the name and the button, on one line. With
     the link in it, the link and "Start over" are what matter: the name goes. */
  @media (max-width:1179px){
    #kiln-sandbox-banner{white-space:nowrap}
    #kiln-sandbox-banner .kiln-sbx-more{display:none}
    .kiln-sbx-get .kiln-sbx-words{display:none}
    #kiln-sandbox-banner.kiln-sbx-get{padding-left:9px}
  }
  /* Phones: a small pill at the bottom left, level with the docked pencil and
     never under it (the pencil's column is kept free on the right). While
     Undo, Redo or Publish share the pencil's row, it sits just above that row.
     It steps aside entirely while a field's toolbar or the menu sheet has the
     bottom of the screen. */
  @media ${MOBILE_MQ}{
    #kiln-sandbox-banner{left:calc(12px + env(safe-area-inset-left,0px));bottom:calc(22px + env(safe-area-inset-bottom,0px));
      max-width:calc(100vw - 108px);box-sizing:border-box;padding:5px 5px 5px 14px;gap:10px;font-size:13px;
      box-shadow:0 6px 22px rgba(0,0,0,.3)}
    #kiln-sandbox-banner span{overflow:hidden;text-overflow:ellipsis}
    #kiln-sandbox-banner button{flex:none;min-height:34px;padding:6px 13px}
    #kiln-sandbox-banner.kiln-sbx-get{padding-left:5px;gap:6px}
    .kiln-sbx-get #kiln-sandbox-get{display:inline-flex;align-items:center;flex:none;box-sizing:border-box;min-height:34px;padding:6px 12px}
    .kiln-row-on #kiln-sandbox-banner{bottom:calc(84px + env(safe-area-inset-bottom,0px))}
    .kiln-tb-open #kiln-sandbox-banner,.kiln-menu-open #kiln-sandbox-banner{display:none}
    /* So does the guide's second tip, "Now publish it.": it stands over
       Publish, just where the banner sits above that row, and the banner lay
       on its first words (firstrun.js marks the page while that tip is up). */
    .kiln-guide-pub #kiln-sandbox-banner{display:none}
  }
  /* The demo's menu is the menu of a real site: every item opens its own
     dialog, and says what a real site does where the demo cannot act. Only
     comments (they need other people) and Sign out (nobody is signed in) are
     left out. */
  [data-kiln-sandbox] #kiln-comments,[data-kiln-sandbox] #kiln-signout{display:none!important}`;
  document.head.appendChild(st);
  const b = document.createElement('div');
  b.id = 'kiln-sandbox-banner';
  b.innerHTML = '<span class="kiln-sbx-words"><b>Your private demo.</b><span class="kiln-sbx-more"> Click any text or image to edit, then hit Publish. Saved only for you; resets in 24h.</span></span>'
    + `<a id="kiln-sandbox-get" href="${START_URL}" target="_blank" rel="noopener">${START_LABEL}</a>`
    + '<button id="kiln-sandbox-reset">Start over</button>';
  document.body.appendChild(b);
  b.querySelector('#kiln-sandbox-reset').onclick = startOver;
  syncSandboxLink();
}

/**
 * "Start over": it used to clear the demo the moment it was pressed, and it is
 * on screen all the time. It asks first, in the editor's own dialog, and says
 * what this browser holds that would go. With nothing to lose it just starts over.
 */
async function startOver() {
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const s = sandboxStore();
  const some = (of) => !!of && Object.values(of).some(v => v && (Array.isArray(v) ? v.length : Object.keys(v).length));
  const lost = { published: some(s.pages) || some(s.history), draft: some(s.drafts),
    unpublished: changeCount() + state.pendingBinaries.size };
  if ((lost.published || lost.draft || lost.unpublished) && !(await askFirst(modal, ownDialogCopy('start-over', lost)))) return;
  sandboxReset();
  location.reload();
}

/**
 * Whether the demo's pill shows its link to Kiln: once this browser's demo has
 * had a publish, whenever the card that offers the same link is not on screen
 * (it closes by itself, with "Keep exploring", or was never shown to a
 * returning visitor). Called when the pill is drawn, after a publish, and when
 * the card goes.
 */
function syncSandboxLink() {
  const pill = document.getElementById('kiln-sandbox-banner');
  if (!pill) return;
  pill.classList.toggle('kiln-sbx-get', hasPublished(sandboxStore()) && !document.getElementById('kiln-guide-card'));
}

async function initSandbox() {
  injectStyles();
  document.documentElement.setAttribute('data-kiln-sandbox', '1');
  sandboxTTLCheck();
  state.user = 'You';
  { const s = sandboxStore(); sandboxWasEmpty = !s.pages?.[sandboxPath()] && !s.history?.[sandboxPath()]; }
  await healSandboxStore();
  restoreSandboxPage();
  // Use the live DOM as the "source" so fields index cleanly and there is no repo fetch.
  state.page = { path: sandboxPath(), text: document.documentElement.outerHTML };
  state.fields = indexHtml(state.page.text);
  renderAdminBar();
  decorateFields();
  noteSandboxLists();
  await initSourceFields();   // demo source fields stage + preview locally (no worker)
  revealFields();
  renderSandboxBanner();
  // What was not published on an earlier visit is offered back, as on a real
  // site ("Pick up where you left off?"), and after that a draft saved here.
  offerPendingRestore();
  restoreAsked.then(offerDraftSandbox);
  bootBlocks();   // chrome shows in the demo; inserting explains it needs a real site
  // First visit to the demo: point at a heading, then at Publish, then say what happened.
  initGuide({ cfg, mobileMq: MOBILE_MQ, cardGone: syncSandboxLink,
    unpublished: () => state.pending.size + state.pendingSource.size + state.pendingBinaries.size + state.pendingStructural.length,
    publishButton: () => document.getElementById('kiln-pubsheet-go') || document.getElementById('kiln-publish-quick') });
}

/**
 * Publish verification — by checking REALITY, not deployment metadata.
 * (Hosts skip superseded builds, so a commit's deployment record can hang
 * forever even though the change shipped inside a later build.)
 *
 *   compare — fetch a page and hash-compare against the exact text we committed
 *   url     — a brand-new file's URL starts answering 200
 *
 * Every publish goes into a localStorage journal, so closing a modal — or the
 * whole tab — never strands you: verification resumes on the next page load
 * and announces when the change is confirmed live.
 */
function djb2(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h);
}
const journalKey = () => `kiln_publishing:${cfg.repo}`;
function journalAll() {
  try { return JSON.parse(localStorage.getItem(journalKey())) || []; } catch { return []; }
}
function journalSave(list) {
  try { localStorage.setItem(journalKey(), JSON.stringify(list)); } catch { /* ignore */ }
}
function journalAdd(entry) {
  const list = journalAll().filter(e => e.target !== entry.target);
  list.push({ ...entry, id: Math.random().toString(36).slice(2), started: Date.now() });
  journalSave(list);
  runJournal();
}

/**
 * The host could not put a change on the site: said by the Kiln button, and in
 * a notice with the way out of it (build-failed.js). While the change stays,
 * every later publish fails with it.
 */
const failedBuilds = new Map();   // sha → { entry, hostSaid }: the changes told of here that did not reach the site, and still stand
function buildFailedNotice(entry, hostSaid) {
  failedBuilds.delete(entry.sha);
  failedBuilds.set(entry.sha, { entry, hostSaid });
  setStatus(BUILD_FAILED_LINE, 'error');
  document.getElementById('kiln-srcfail')?.remove();
  const copy = buildFailedCopy({ desc: entry.desc, said: hostSaid, owner: mode === 'admin' });
  const bar = document.createElement('div');
  bar.id = 'kiln-srcfail';
  bar.innerHTML = `
    <div class="kiln-srcfail-head"><strong>${escapeHtml(copy.head)}</strong> ${escapeHtml(copy.text)}
      ${mode === 'admin' && !state.kept ? `<a class="kiln-status-link" href="https://github.com/${escapeHtml(cfg.repo)}/commit/${escapeHtml(entry.sha)}" target="_blank" rel="noopener">See it on GitHub</a>` : ''}</div>
    <div class="kiln-srcfail-row"><span>${escapeHtml(copy.what)}</span>
      <button class="kiln-btn-ghost" id="kiln-srcfail-undo">${UNDO_ICON} ${escapeHtml(copy.undo)}</button></div>
    <button class="kiln-btn-ghost" id="kiln-srcfail-x">Dismiss</button>`;
  noticeColumn().prepend(bar);
  // Put away, or undone: the change before it that did not reach the site either still stops the next one, so it is told now.
  const over = () => { failedBuilds.delete(entry.sha); bar.remove(); const before = [...failedBuilds.values()].pop(); if (before) buildFailedNotice(before.entry, before.hostSaid); return !before; };
  bar.querySelector('#kiln-srcfail-x').onclick = over;
  const btn = bar.querySelector('#kiln-srcfail-undo');
  btn.onclick = async () => {
    btn.disabled = true;
    // Published in this visit, as one page: the undo that also puts the edits back on the page, unpublished.
    if (state.lastRecord?.sha === entry.sha) { if (await undoPublish(state.lastRecord, { reached: false })) over(); else btn.disabled = false; return; }
    setStatus('Undoing that change…', 'saving');
    try {
      const r = await whileSending(() => takeChangeBack({ gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', sha: entry.sha }));
      if (!r.ok) { setStatus(r.reason === 'changed' ? TAKEN_BACK_CHANGED : TAKEN_BACK_MANY, 'error'); return; }
      const none = over();
      _sitePagesCache = null;
      if (r.paths.includes(state.page?.path)) await loadPageSource().catch(err => console.warn('[kiln] the page could not be read back after an undo', err));
      if (none) setStatus(TAKEN_BACK, 'saved', { hold: 12000 });
    } catch (err) {
      console.error('[kiln] take back', err);
      btn.disabled = false;
      say(err, 'undone', notDone('That change was not undone.', err));
    }
  };
}

let journalTimer = null;
let journalTickN = 0;
function runJournal() {
  if (journalTimer) return;
  const run = async () => {
    const list = journalAll();
    if (!list.length) {
      clearInterval(journalTimer); journalTimer = null;
      // "live ✓" has just been said: it stays long enough to be read (went-live.js).
      // That line moves on to the resting line by itself, from when it was really
      // shown (setStatus, lineLeaves). This is for the other ways a watch can end.
      const said = state.lastLive ? Date.now() - state.lastLive.at : Infinity;
      const stays = isMobileEditor() ? LIVE_STAYS_PHONE : LIVE_STAYS;
      setStatusIdle(said < stays ? Math.max(4000, stays - said) : undefined);
      return;
    }
    journalTickN++;
    const keep = [];
    let failed = false;
    for (const e of list) {
      // Deploy state (entries that carry a commit sha) is an ACCELERANT and a
      // failure detector, never the source of truth for "live" — hosts skip
      // superseded builds, so a commit's own deployment can hang forever while
      // the change ships inside a later build. The url/compare probe below
      // still decides. Polled every 2nd tick (12s) to stay polite via proxy.
      if (e.sha && !e.deployed && !e.passed && state.gh && journalTickN % 2 === 1) {
        try {
          const { state: ds, said: hostSaid } = await deployStory(state.gh, cfg.repo, e.sha);
          if ((ds === 'failure' || ds === 'error') && causeOf(hostSaid)?.code === 'stopped'
            && (await branchHead(state.gh, cfg.repo, cfg.branch || 'main')).sha !== e.sha) {
            e.passed = true;   // the host left it for a newer change, which carries this one: whether it is live, the page itself says
          } else if (ds === 'failure' || ds === 'error') {
            buildFailedNotice(e, hostSaid);
            failed = true;
            continue;                       // drop the entry — it will never go live
          }
          if (ds === 'success') e.deployed = true;   // strong signal; probe confirms below
        } catch { /* deploy-state read failed — the probe still decides */ }
      }
      // Brought back a moment after it was deleted: the page the site still shows may be the one from before the delete.
      if (e.notYet > Date.now() && !e.deployed) { keep.push(e); continue; }
      let live = false;
      try {
        if (e.type === 'url') {
          const r = await fetch(`${e.target}${e.target.includes('?') ? '&' : '?'}kilncb=${Date.now()}`,
            { method: 'HEAD', cache: 'no-store' });
          if (behindSignIn(r)) continue;   // a members page, and this browser is not signed in there: it cannot be seen from here
          live = r.ok;
        } else {
          // A new address each time, so no copy kept on the way is what answers.
          const served = async () => {
            const res = await fetch(`${e.target}?kilncb=${Date.now()}${Math.random().toString(36).slice(2, 6)}`, { cache: 'no-store' });
            return res.ok && djb2(await res.text()) === e.expect;
          };
          // One good answer is not proof: the copies of a site around the network
          // do not all change at once. Several in a row, a little apart (went-live.js).
          live = await served() && await stillThere(served);
        }
      } catch { /* network blip — keep waiting */ }
      if (live) {
        state.lastLive = { at: Date.now(), desc: e.desc };
        // It stays long enough to be read by someone who had looked away (went-live.js).
        const hold = isMobileEditor() ? LIVE_STAYS_PHONE : LIVE_STAYS;
        // What follows it is said with it (rest): the line may be shown later than now, after "Published. Undo" has had its ten seconds.
        // A publish that brings its own sentence says it (theme.js: "The new theme is live ✓"). What a theme
        // change would offer under "View site" is the style sheet, so it is not offered.
        if (e.live) setStatus(e.live, 'saved', { hold, rest: true });
        else if (e.deployed) setStatus('Live ✓ View site', 'saved', { href: e.target, hold, rest: true });
        else setStatus(`${e.desc}: live ✓`, 'saved', { hold, rest: true });
        if (e.target === location.pathname || e.target === location.pathname + location.search) swapImagePreviews();
      } else if (Date.now() - e.started > 6 * 60 * 1000) {
        // Saved, and not showing: the editor cannot tell why, and says so, with how to check.
        setStatus(PUBLISHED_NOT_SEEN, 'saved');
      } else {
        keep.push(e);
      }
    }
    // A publish made while this look was under way is on the list by now, and stays on it; what it took the place of does not.
    const now = journalAll(), looked = new Set(list.map(e => e.id));
    journalSave([...keep.filter(e => now.some(x => x.id === e.id)), ...now.filter(e => !looked.has(e.id))]);
    if (keep.length && !failed && !keep.every(e => Number(e.quiet) > Date.now())) {
      setStatus(goingLiveLabel(keep), 'saving');
    }
  };
  const tick = async () => {
    if (journalBusy) return;
    journalBusy = true;
    try { await run(); } finally { journalBusy = false; }
  };
  journalTimer = setInterval(tick, 6000);
  tick();
}

function setStatusIdle(after = 4000) {
  const then = statusShown;
  setTimeout(() => {
    // Never let the idle reset paper over a visible failure (e.g. build failed).
    const el = document.getElementById('kiln-status');
    if (!el || el.classList.contains('kiln-status--error')) return;
    // Nor over a line that came after the one this was set for: "Removed. Undo"
    // has ten seconds, and this used to take it away after four.
    if (statusShown !== then) return;
    // On a phone the toast covers the page: it returns only with news, and
    // "you are still signed in" is not news.
    if (isMobileEditor()) { el.hidden = true; return; }
    restStatus();
  }, after);
}

/** The line the editor rests on. After a publish went live it goes on saying so, with the time (went-live.js). */
function restStatus() {
  setStatus(restLine(state.user, state.lastLive, { limits: limitsHere() }), 'idle', state.lastLive ? { hold: LIVE_STAYS } : undefined);
}

function swapImagePreviews() {
  document.querySelectorAll('img[data-kiln-src]').forEach(img => {
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.src = img.getAttribute('data-kiln-src');
    img.removeAttribute('data-kiln-src');
  });
}

/** Compatibility wrapper: page-edit publishes register a compare entry. */
function watchDeploy(sha, committedText, desc = 'Your page edit', set = null) {
  if (committedText) {
    // A set brings its own "going live" line, and leaves its done line to be read first (quiet).
    journalAdd({ type: 'compare', target: location.pathname, expect: djb2(committedText), desc, sha,
      ...(set ? { going: set.going, quiet: Date.now() + set.stays } : {}) });
  } else {
    setStatus(ownerWords('Published to GitHub ✓', state.kept), 'saved');
    setStatusIdle();
  }
}

// ─── New post / new page ─────────────────────────────────────────────────────

// What the two kinds are, on a site with templates and in the demo.
const NEW_POST_SAYS = 'Appears in the journal automatically.';
const NEW_PAGE_SAYS = 'A standalone page (e.g. /services.html). Add it to the menu afterwards.';

function newContent() {
  const m = modal(`
    <h3>Create something new</h3>
    <div class="kiln-roles">
      <label class="kiln-role"><input type="radio" name="kiln-new-kind" value="post" checked>
        <span><strong>Blog post</strong><br><small id="kiln-np-postsays">${cfg.sandbox ? NEW_POST_SAYS : '&nbsp;'}</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-new-kind" value="page">
        <span><strong>Page</strong><br><small id="kiln-np-pagesays">${cfg.sandbox ? NEW_PAGE_SAYS : '&nbsp;'}</small></span></label>
    </div>
    <label>Title <input type="text" id="kiln-np-title" placeholder="What's it called?"></label>
    <label id="kiln-np-whowrap" hidden>Who can open it <select id="kiln-np-who"><option value="">Everyone</option><option value="members">Members only</option></select></label>
    <p class="kiln-np-step" id="kiln-np-wait" role="status"${cfg.sandbox ? ' hidden' : ''}>Looking at your site…</p>
    <div id="kiln-np-own" hidden>
      <label>Start from <select id="kiln-np-start"></select></label>
      <label id="kiln-np-listed">Listed on <select id="kiln-np-list"></select></label>
      <label><span id="kiln-np-linesays">${lineLabel('page', false)}</span> <input type="text" id="kiln-np-line" maxlength="200"></label>
      <label class="kiln-np-check" id="kiln-np-menuwrap"><input type="checkbox" id="kiln-np-menu" checked> <span></span></label>
    </div>
    ${!cfg.sandbox && hasFeature('ai') ? `<label>Brief: let AI draft the content (optional)
      <textarea id="kiln-np-brief" rows="2" maxlength="2000" style="width:100%;font:inherit;resize:vertical"
        placeholder="One line on what it should say, e.g. 'Announcing our fall pie menu'"></textarea></label>` : ''}
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-np-go">Create</button>
    </div>
    <p class="kiln-np-step" id="kiln-np-said" role="status"></p>`);
  // What is typed here is set aside while the page is being made, not thrown
  // away: if it does not go through, the form comes back as it was.
  const form = document.createElement('div');
  const progress = document.createElement('div');
  const formBody = m.querySelector('.kiln-modal-body');
  form.append(...formBody.childNodes);
  formBody.append(form, progress);
  form.querySelector('#kiln-np-title').focus();
  const own = cfg.sandbox ? null : ownPagesForm(form);
  m.querySelector('#kiln-np-go').onclick = async () => {
    const title = m.querySelector('#kiln-np-title').value.trim();
    const kind = m.querySelector('input[name="kiln-new-kind"]:checked').value;
    const brief = m.querySelector('#kiln-np-brief')?.value.trim() || '';
    if (!title) { m.querySelector('#kiln-np-said').textContent = 'Give it a title first.'; m.querySelector('#kiln-np-title').focus(); return; }
    if (cfg.sandbox) { m.querySelector('#kiln-np-said').textContent = demoSays('newpage'); return; }
    // An accented letter becomes its plain letter, and a title with none still gets an address of its own (page-address.js).
    const slug = pageAddress(title, { kind, stamp: Date.now().toString(36) });
    const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '';
    const branch = cfg.branch || 'main';
    const members = !!own && own.members(kind);
    const href = kind === 'post' ? `/blog/${slug}.html` : `/${members ? 'members/' : ''}${slug}.html`;
    const body = progress;
    form.style.display = 'none';
    body.style.display = '';
    body.innerHTML = `<h3>Publishing “${escapeHtml(title)}”</h3>
      <p class="kiln-np-step" id="kiln-np-status">${ownerWords('Saving to GitHub…', state.kept)}</p>
      <div class="kiln-modal-actions">
        <button class="kiln-btn-ghost" data-close>Close</button>
        <button class="kiln-btn-publish" id="kiln-np-open" disabled>Open it →</button>
      </div>`;
    const status = body.querySelector('#kiln-np-status');
    const openBtn = body.querySelector('#kiln-np-open');
    // Counted as a save from the press of the button until the new file is
    // written or the attempt has failed (sending.js).
    const sent = cfg.sandbox ? () => {} : state.sending.start();
    try {
      // A site with no templates: made from one of its own pages (new-from-site.js).
      const chosen = await own.chosen(kind);
      const filePath = root + href.slice(1);
      const exists = chosen ? null : await getFile(state.gh, cfg.repo, filePath, branch).catch(err => {
        if (err.status === 404) return null;
        throw err;
      });
      if (exists) throw said(`${href} is already a page on this site, so please pick another title`);

      // Optional AI draft: fill the template's remaining text fields from the
      // brief BEFORE the commit that creates the page. The title comes from the
      // title input and the date stays untouched; drafted values are plain text,
      // escaped like the title, so they ride the same pipeline as everything
      // else. Any failure degrades to creating the page un-filled.
      let draftFailed = '';
      const aiDraft = async (html, only = null) => {
        if (!brief) return html;
        const skip = new Set(['post_title', 'post_date', 'page_title']);
        const fillable = [...indexHtml(html).fields.values()]
          .filter(f => f.kind === 'field' && f.inner && !skip.has(f.key) && (!only || only.includes(f.key)))
          .slice(0, 20)
          .map(f => ({ key: f.key, hint: humanizeKey(f.key) }));
        if (!fillable.length) return html;
        status.textContent = 'Drafting the content with AI…';
        const r = await draftFill(brief, fillable);
        status.textContent = ownerWords('Saving to GitHub…', state.kept);
        if (r.error) { draftFailed = r.error; return html; }
        const edits = Object.entries(r.fields).map(([key, text]) => ({ key,
          html: only ? String(text).split(/\n\s*\n/).filter(p => p.trim()).map(p => `<p>${escapeHtml(p.trim())}</p>`).join('\n') : escapeHtml(text) }));
        return edits.length ? applyEdits(html, edits).html : html;
      };

      const files = [];
      let withCard = null;
      // A file the new page is made from that is not on the site is told in plain words (new-page.js).
      const need = (file, what) => getFile(state.gh, cfg.repo, root + file, branch).catch(err => { throw err.status === 404 ? said(missingWords(what)) : err; });
      // Whatever the starting page holds, the page that is written names its
      // character set and loads Kiln, from where this site's pages load it.
      const kilnFiles = kilnFilesOn([...document.scripts].map(s => s.getAttribute('src')), location.href);
      const ready = (html) => readyPage(html, kilnFiles).html;
      if (chosen) {
        const made = await createNew({
          gh: state.gh, repo: cfg.repo, branch, root, kind, title, slug, line: chosen.line, date: kind === 'post' ? dateHere() : '',
          start: chosen.start, starts: chosen.compare, list: chosen.list, seen: chosen.seen, mine: canChange, owner: mode === 'admin', menuKey: chosen.menuKey, origin: location.origin, ready,
          draft: (html, keys) => aiDraft(html, [keys.body]), notForText, members, sitemap: sitemapHere(),
          onStep: (step) => { status.textContent = step.step === 'menu' ? `Putting it in the menu… ${step.done}/${step.of}` : ownerWords('Saving to GitHub…', state.kept); },
        });
        _sitePagesCache = null;
        newIsMade({ m, body, made, kind, title, branch, draftFailed });
        return;
      }
      if (kind === 'post') {
        const tpl = await need('_templates/post.html', 'post');
        const cardTpl = await need('_templates/post-card.html', 'card');
        const blogIndex = await need('blog/index.html', 'blog');
        const postHtml = ready(await aiDraft(applyEdits(tpl.text, [
          { key: 'post_title', html: escapeHtml(title) },
          { key: 'post_date', html: escapeHtml(date) },
        ]).html.replaceAll('{{title}}', () => escapeHtml(title))));
        const card = cardTpl.text
          .replaceAll('{{title}}', () => escapeHtml(title))
          .replaceAll('{{href}}', href)
          .replaceAll('{{date}}', escapeHtml(date));
        // Put into the blog's own page as that page is when the change is made: a draft by AI takes a while, and somebody may publish to it meanwhile.
        withCard = (index) => {
          const made = applyEdits(index, [{ key: 'post_list', prepend: '\n      ' + card.trim() }]);
          if (!made.applied.length) throw said(noPostList({ blocks: [...indexHtml(index).fields.values()].some(f => f.kind === 'repeat') }));
          return made.html;
        };
        withCard(blogIndex.text);   // a blog page with no list is said before anything is written
        files.push({ path: filePath, text: postHtml });
      } else {
        if (members) stillForMembers((await lookAtSite({ gh: state.gh, repo: cfg.repo, branch, root })).files);
        const tpl = await need('_templates/page.html', 'page');
        // The template is written for a page at the top of the site; one for members only is a folder down.
        const pageHtml = ready(await aiDraft(applyEdits(members ? pageMoved(tpl.text, 'page.html', 'members/page.html') : tpl.text, [
          { key: 'page_title', html: escapeHtml(title) },
        ]).html.replaceAll('{{title}}', () => escapeHtml(title))));
        files.push({ path: filePath, text: pageHtml });
      }

      let map = sitemapHere();
      const write = () => commitFresh(state.gh, cfg.repo, branch, async ({ list, read }) => {
        // Somebody may have made a page with this very title meanwhile: theirs is not written over.
        const there = new Map(((await list())?.tree || []).filter(t => t.type === 'blob').map(t => [t.path, t.sha]));
        if (there.has(filePath)) throw said(`${href} is already a page on this site, so please pick another title`);
        const index = `${root}blog/index.html`, rules = root + FORWARDS_FILE, rel = filePath.slice(root.length);
        const all = withCard ? [...files, { path: index, text: withCard((await read(index, there.get(index))).text) }] : [...files];
        // The address of a page that was deleted and leads on (forwarding.js): with those lines the new page could not be seen.
        const lines = there.has(rules) ? (await read(rules, there.get(rules))).text : '';
        if (forwardedByKiln(lines, rel)) {
          if (mode !== 'admin') throw said(leadsOn(href));
          const left = withoutForward(lines, rel);
          all.push(left.trim() ? { path: rules, text: left } : { path: rules, gone: true });
        }
        if (map) all.push(...await sitemapAlong({ there, read, root, add: [{ rel, html: files[0].text }], make: map.make, editor: mode !== 'admin' }));
        return { files: all,
          message: `New ${kind}: ${title} (via Kiln)\n\n${newDetails({ pages: [filePath], list: kind === 'post' ? index : '' })}` };
      });
      // A service from before this lets an invited editor write no sitemap: the page is made without it.
      const { commit } = await write().catch(err => { if (!map || !refusedSitemap(err)) throw err; map = null; return write(); });

      journalAdd({ type: 'url', target: href, desc: `New ${kind} “${title}”`, sha: commit.sha });
      status.innerHTML = `Saved ✓ The site is rebuilding, ${TAKES}.<br>
        ${draftFailed ? `<small>The AI did not write a draft, so the ${kind} was created without one. ${escapeHtml(draftFailed)}</small><br>` : ''}
        <small>Safe to close this window: Kiln keeps watching in the background and the link below
        starts working the moment the ${kind} is live${kind === 'page' && !members ? ', then add it to your navigation via <strong>Site menu</strong>' : ''}.</small>`;
      const started = Date.now();
      const poll = async () => {
        if (!document.body.contains(m)) return;
        try {
          const r = await fetch(`${href}?kilncb=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
          if (behindSignIn(r)) { membersCanOpen(status, openBtn, href); return; }
          if (r.ok) {
            status.innerHTML = `<strong>Live ✓</strong> Open it and click into the text to write.${
              kind === 'page' && !members ? ' Then add it to your navigation via <strong>Site menu</strong>.' : ''}`;
            openBtn.disabled = false;
            openBtn.onclick = () => { window.location.assign(href); };
            return;
          }
        } catch { /* keep polling */ }
        if (Date.now() - started > 5 * 60 * 1000) {
          status.textContent = 'Still building. Kiln keeps watching in the background. The page WILL appear; check the journal/menu in a minute.';
          return;
        }
        sayLonger(status, started);
        setTimeout(poll, 5000);
      };
      poll();
    } catch (err) {
      console.error('[kiln] new', kind, err);
      // The form again, with what was typed, and why it did not go through.
      body.style.display = 'none';
      form.style.display = '';
      m.querySelector('#kiln-np-said').textContent = err.unsure || stopped(err, 'created', typedIn(form)) || notDone('Nothing was created.', err);
    } finally { sent(); }
  };
}

/** The site answered with its members' sign-in page: this browser is not signed in there, so whether the page is up yet cannot be seen from here. */
function behindSignIn(r) { return r.redirected && isSignInPage(new URL(r.url).pathname); }
/** Said then, with the way in: the sign-in page takes the person editing the site through by itself. */
function membersCanOpen(status, open, href) {
  status.textContent = 'Saved ✓ Only members can open it. It is at its address in a minute.';
  open.disabled = false;
  open.onclick = () => { window.location.assign(href); };
}

/**
 * What puts a new page into the site's sitemap (site-map.js), or null to leave the sitemap alone: a site built from
 * content files makes its own. An invited editor's page goes into the sitemap there is; only the owner's makes one.
 */
function sitemapHere() {
  if (cfg.mode === 'source') return null;
  const root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '';
  const at = state.page?.path?.startsWith(root) ? state.page.path.slice(root.length) : '';
  return { make: { here: location.href, at, bare: !!at && !/(?:^|\/)index\.html?$/i.test(at) && !/\.html?$/i.test(location.pathname) } };
}

/** Today, as this site's visitors would write it. */
function dateHere() {
  const how = { year: 'numeric', month: 'long', day: 'numeric' };
  try { return new Date().toLocaleDateString(document.documentElement.lang || 'en-US', how); } catch { return new Date().toLocaleDateString('en-US', how); }
}

/** The addresses the site's menu and header lead to, as they are written. */
const siteMenuHrefs = () => [...document.querySelectorAll('nav a[href], header a[href], [data-cms-menu] a[href]')].filter(a => !a.closest(KILN_CHROME)).map(a => a.getAttribute('href'));

/** May this person change that file (its path in the repository)? The owner may change them all. */
const canChange = (path) => mode !== 'editor' || pageInScope(path);

/**
 * The part of "New post or page" for a site with no templates: which of the
 * site's own pages to start from, which page a post is listed on, and whether
 * the menu gets a link. It stays hidden on a site that has templates, where
 * nothing is different. Until the site has been read the form says only that
 * we are looking, since what the two kinds do is not the same on both.
 * `chosen(kind)` waits for the look at the site and answers with what is
 * chosen, or null on a site with templates.
 */
function ownPagesForm(form) {
  const at = (id) => form.querySelector(`#kiln-np-${id}`);
  const root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '';
  const base = { gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root };
  const kindNow = () => form.querySelector('input[name="kiln-new-kind"]:checked').value;
  // The link in the menu is written into every page, so only someone who may change them all is offered it.
  const menuKey = hasFeature('menu') && pageInScope('') ? [...state.fields.fields.values()].find(f => f.kind === 'menu')?.key || null : null;
  let site = null;
  const asked = new Map();   // kind → its offers
  let onList = true;         // does the chosen blog page show the one line about a post?
  const look = () => {
    if (!site) { site = lookAtSite(base); site.catch(() => { site = null; }); }
    return site;
  };
  const offersFor = (kind) => {
    if (!asked.has(kind)) {
      const p = look().then(s => (s.templates ? null : offers({ ...base, site: s, kind, here: state.page?.path?.startsWith(root) ? state.page.path.slice(root.length) : '',
        mine: canChange, menuHrefs: siteMenuHrefs() })));
      asked.set(kind, p);
      p.catch(() => asked.delete(kind));
    }
    return asked.get(kind);
  };
  // A site with a members area that is guarded at this moment: a page can be made for members only, by whoever may add
  // one in members/. On a members page that is what is picked.
  let guarded = false;
  const forMembers = (kind) => kind === 'page' && !at('whowrap').hidden && at('who').value === 'members';
  const tick = menuTick(at('menu'));
  let pageNote = '', example = '/services.html';
  const who = () => {
    at('whowrap').hidden = !(guarded && kindNow() === 'page' && canChange(`${root}members/`));
    const members = forMembers(kindNow());
    tick(members);
    if (pageNote) at('pagesays').textContent = members ? `A page only members can open, such as /members${example}.` : pageNote;
  };
  look().then(s => guardedNow(s.files.keys())).then(yes => { guarded = yes; if (yes && inMembersArea(location.pathname)) { at('who').value = 'members'; form.querySelector('input[name="kiln-new-kind"][value="page"]').click(); } who(); }).catch(() => {});
  const option = (value, label, picked) => `<option value="${escapeHtml(value)}"${picked ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  const menuLine = () => {
    const post = kindNow() === 'post';
    at('menuwrap').hidden = !menuKey || (post && at('list').value !== '');
    at('linesays').textContent = lineLabel(kindNow(), at('list').value === '' || onList);
    at('menuwrap').querySelector('span').textContent = post ? 'Add the new blog page to the menu' : 'Add it to the menu';
  };
  // What the two kinds are, once it is known which kind of site this is.
  const tell = (post, page) => { at('postsays').textContent = post; pageNote = page; who(); at('wait').hidden = true; };
  const show = async () => {
    const kind = kindNow();
    try {
      const s = await look();
      if (s.templates) { tell(NEW_POST_SAYS, NEW_PAGE_SAYS); return; }
      if (kindNow() !== kind) return;
      if (inFolders(s.pages)) example = '/services/';
      tell('Goes on your blog page, newest first.', `A page of its own, such as ${example}.`);
      at('own').hidden = false;
      at('listed').hidden = kind !== 'post';
      for (const id of ['start', 'list']) { at(id).disabled = true; at(id).innerHTML = option('', 'Looking at your pages…'); }
      menuLine();
      const o = await offersFor(kind);
      if (kindNow() !== kind) return;
      at('start').innerHTML = o.starts.map(p => option(p.rel, p.label === p.href ? p.href : `${p.label} (${p.href})`, p.picked)).join('') || option('', 'None of the pages you can change');
      onList = o.list ? o.list.line : true;
      at('list').innerHTML = (o.list ? option(o.list.rel, `${o.list.label} (${o.list.href})`, true) : '') + option('', 'A new page called Blog', !o.list);
      for (const id of ['start', 'list']) at(id).disabled = false;
      menuLine();
    } catch (err) {
      // Asked again, and told, when Create is pressed.
      console.warn('[kiln] looking at the site for a new page', err);
      if (!at('wait').hidden) tell('Goes on the blog page, newest first.', 'A page of its own.');
    }
  };
  form.querySelectorAll('input[name="kiln-new-kind"]').forEach(r => { r.addEventListener('change', show); r.addEventListener('change', who); });
  at('list').addEventListener('change', menuLine);
  at('who').addEventListener('change', who);
  show();
  return {
    members: forMembers,
    chosen: async (kind) => {
      const o = await offersFor(kind);
      if (!o) return null;
      if (at('start').disabled) await show();
      const start = at('start').value || o.starts.find(p => p.picked)?.rel;
      if (!start) throw said(mode === 'editor' ? 'None of the pages you can change can be used to start a new one from, so please ask the site’s owner' : 'No page of this site can be used to start a new one from');
      const list = kind === 'post' ? at('list').value || null : null;
      return { start, compare: o.compare, seen: o.seen, list, line: at('line').value.trim(), menuKey: menuKey && !at('menuwrap').hidden && at('menu').checked ? menuKey : null };
    },
  };
}

/** A new page or post is saved: when it is live, how to link to it when the menu does not, and Undo. */
function newIsMade({ m, body, made, kind, title, branch, draftFailed }) {
  const { href, listHref, newList } = made;
  const inMenu = menuWords(made.menu);
  const entry = { type: 'url', target: href, desc: `New ${kind} “${title}”`, sha: made.commit.sha };
  journalAdd(entry);
  // An invited editor cannot take a file away (the service refuses it), so Undo is the owner's.
  const canUndo = mode !== 'editor';
  const where = newList ? `It is on your new blog page, <strong>${escapeHtml(listHref)}</strong>${inMenu ? `, which is ${inMenu}` : ''}.`
    : kind === 'post' ? `It is first on <strong>${escapeHtml(listHref)}</strong>.` : inMenu ? `It is ${inMenu}.` : '';
  // What nothing leads to yet: the page itself, or the blog page made for a post.
  const unlinked = inMenu ? '' : newList ? listHref : kind === 'page' ? href : '';
  body.innerHTML = `<h3>“${escapeHtml(title)}”</h3>
    <p class="kiln-np-step" id="kiln-np-status" role="status">Saved ✓ The site is rebuilding, ${TAKES}. You can close this window.</p>
    ${where ? `<p class="kiln-np-step">${where}</p>` : ''}
    ${draftFailed ? `<p class="kiln-np-step">The AI did not write a draft, so the ${kind} was created without one. ${escapeHtml(draftFailed)}</p>` : ''}
    ${unlinked ? `<label>To link to ${newList ? 'the blog page' : 'it'}, select some words on a page, press the link button and paste this
      <span class="kiln-linkrow"><input type="text" id="kiln-np-address" readonly value="${escapeHtml(unlinked)}"><button class="kiln-btn-ghost" id="kiln-np-copy">Copy</button></span></label>` : ''}
    <div class="kiln-modal-actions">
      ${canUndo ? '<button class="kiln-btn-ghost" id="kiln-np-undo">Undo</button>' : ''}
      <button class="kiln-btn-ghost" data-close>Close</button>
      <button class="kiln-btn-publish" id="kiln-np-open" disabled>Open it →</button>
    </div>`;
  const status = body.querySelector('#kiln-np-status'), open = body.querySelector('#kiln-np-open'), undo = body.querySelector('#kiln-np-undo');
  let undone = false;
  const copy = body.querySelector('#kiln-np-copy');
  if (copy) copy.onclick = async () => {
    const box = body.querySelector('#kiln-np-address');
    try { await navigator.clipboard.writeText(unlinked); copy.textContent = 'Copied ✓'; } catch { box.select(); }
  };
  if (undo) undo.onclick = async () => {
    const shut = open.disabled;
    undo.disabled = true; open.disabled = true;
    status.textContent = 'Undoing…';
    try {
      const r = await whileSending(() => takeBack({ gh: state.gh, repo: cfg.repo, branch, made: made.made, details: made.details, title, kind }));
      if (!r.ok) { open.disabled = shut; status.textContent = 'Somebody has changed this since, so Undo would take their work away too. Nothing was changed.'; return; }
      undone = true;
      _sitePagesCache = null;
      journalSave(journalAll().filter(e => e.sha !== entry.sha));
      undo.remove(); open.remove();
      body.querySelectorAll('p:not(#kiln-np-status), label').forEach(el => el.remove());
      status.textContent = `Undone. The ${kind} is taken away again, and the rest of the site is as it was.`;
      setStatus('Undone', 'saved'); setStatusIdle();
    } catch (err) {
      console.error('[kiln] undo new', err);
      undo.disabled = false; open.disabled = shut;
      status.textContent = err.unsure || stopped(err) || notDone('It was not undone.', err);
    }
  };
  const started = Date.now();
  const poll = async () => {
    if (undone || !document.body.contains(m)) return;
    try {
      const r = await fetch(`${href}?kilncb=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
      if (undone) return;
      if (behindSignIn(r)) { membersCanOpen(status, open, href); return; }
      if (r.ok) {
        status.innerHTML = `<strong>Live ✓</strong> Open it and click “${WRITE_HERE}” to write.`;
        open.disabled = false;
        open.onclick = () => { window.location.assign(href); };
        return;
      }
    } catch { /* asked again */ }
    if (Date.now() - started > 5 * 60 * 1000) { status.textContent = 'The site is still rebuilding. The page shows up at its address when that is done.'; return; }
    sayLonger(status, started);
    setTimeout(poll, 5000);
  };
  poll();
}

// ─── Menu editor ─────────────────────────────────────────────────────────────

function menuEditor() {
  const menuField = [...state.fields.fields.values()].find(f => f.kind === 'menu');
  // The demo shows the dialog with the links of the page's own menu in it,
  // whether or not that menu is marked for Kiln: nothing is saved there anyway.
  const demoNav = cfg.sandbox && !menuField
    ? [...document.querySelectorAll('header nav, nav')].find(n => !n.closest(KILN_CHROME) && n.querySelector('a')) : null;
  if (!menuField && !demoNav) {
    modal(`<h3>No editable menu</h3>
      <p class="kiln-dim">This page's navigation isn't marked with <code>data-cms-menu</code>,
      so Kiln can't manage it. See the docs to enable menu editing.</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  // Parse the current items from this page's source.
  const innerHtml = demoNav ? demoNav.innerHTML : state.page.text.slice(menuField.inner.start, menuField.inner.end);
  // The links as this page's own text holds them (menu-links.js). Each row
  // remembers which link it was, so that a save can leave that link's own
  // attributes, on every page, exactly as they are.
  const origin = menuLinks(innerHtml);
  let rows = origin.map((l, i) => ({ label: l.label, href: l.href || '/', from: i }));
  origin.forEach((l) => { if (!l.href) l.href = '/'; });   // a row shows "/" for a link with no address: that is not a change

  const m = modal(`
    <h3>Site menu</h3>
    <p class="kiln-dim">Changes are made on <strong>every page</strong> of the site, in one saved change.</p>
    <div id="kiln-menu-rows"></div>
    <button class="kiln-btn-ghost" id="kiln-menu-add">+ Add menu item</button>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-menu-save">Save to all pages</button>
    </div>
    <p class="kiln-np-step" id="kiln-menu-status"></p>`);

  const rowsEl = m.querySelector('#kiln-menu-rows');
  function render() {
    rowsEl.innerHTML = '';
    rows.forEach((row, i) => {
      const div = document.createElement('div');
      div.className = 'kiln-menu-row';
      div.innerHTML = `
        <input type="text" class="kiln-menu-label" value="${escapeHtml(row.label)}" placeholder="Label">
        <input type="text" class="kiln-menu-href" value="${escapeHtml(row.href)}" placeholder="/page.html">
        <button title="Move up">↑</button><button title="Move down">↓</button><button title="Remove">✕</button>`;
      const [up, down, del] = div.querySelectorAll('button');
      div.querySelector('.kiln-menu-label').oninput = (e) => { rows[i].label = e.target.value; };
      div.querySelector('.kiln-menu-href').oninput = (e) => { rows[i].href = e.target.value; };
      up.onclick = () => { if (i > 0) { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; render(); } };
      down.onclick = () => { if (i < rows.length - 1) { [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; render(); } };
      del.onclick = () => { rows.splice(i, 1); render(); };
      rowsEl.appendChild(div);
    });
  }
  render();
  m.querySelector('#kiln-menu-add').onclick = () => { rows.splice(placeInRows(rows, placeForNew(innerHtml)), 0, { label: 'New item', href: '/', from: null }); render(); };

  m.querySelector('#kiln-menu-save').onclick = async () => {
    const status = m.querySelector('#kiln-menu-status');
    if (cfg.sandbox) { status.textContent = demoSays('menu'); return; }
    const menuKey = menuField.key;
    // Each page's menu is worked out from that page's own text (menu-links.js):
    // a link that was there keeps every attribute it has on that page, a new
    // one is written like its neighbours, and the whitespace around them stays.
    // An address is made safe there before it is written (safeUrl), since a
    // menu's inside does not go through the sanitizer.
    const asked = rows.map(r => ({ ...r }));
    try {
      // Every page is read, then all of them are saved as one change, or none
      // is (menu-save.js): a refusal part-way leaves the site as it was.
      const branch = cfg.branch || 'main';
      // From this press until the save has answered or failed, leaving the page asks first (sending.js).
      const sent = state.sending.start();
      const { changed, skipped: skippedPages, same, commit } = await saveMenuEverywhere({
        gh: state.gh, repo: cfg.repo, branch, menuKey, rewrite: (inner) => rewriteMenu(inner, origin, asked), applyEdits,
        onStep: (step) => { status.textContent = menuStepText(step); },
      }).finally(sent);
      // Nothing differs from what the pages already hold: no page is written, and that is said.
      if (!commit && same) { status.textContent = MENU_SAME; return; }
      if (!commit) throw said('No page of the site has this menu marked for Kiln. For the owner: the menu needs a matching data-cms-menu container');
      const thisPage = changed.find(c => c.path === state.page.path);
      if (thisPage) journalAdd({ type: 'compare', target: location.pathname, expect: djb2(thisPage.text), desc: 'Menu update', sha: commit.sha });
      // The page's file as it is now: the menu opened again shows the links just saved, and saving it keeps them.
      if (thisPage) await showReplaced().catch(err => console.warn('[kiln] the page could not be read again', err));
      if (!thisPage) {
        // This page's own menu needed no change, so there is nothing to watch for here.
        status.textContent = `The menu is saved on ${changed.length} other page${changed.length === 1 ? '' : 's'}. This page already had it, so it was left as it is.`;
        return;
      }
      status.innerHTML = `Step 2 of 3 · Saved ✓ The site is rebuilding.
        ${skippedPages ? skippedPages + ' page(s) had no managed menu and were left alone.' : ''}<br>
        <small><strong>You can close this window.</strong> Kiln keeps watching in the background and
        will say “Menu update: live ✓” by the Kiln button when it's done.</small>`;
      const started = Date.now();
      const poll = async () => {
        if (!document.body.contains(m)) return;
        try {
          const res = await fetch(`${location.pathname}?kilncb=${Date.now()}`, { cache: 'no-store' });
          if (thisPage && res.ok && djb2(await res.text()) === djb2(thisPage.text)) {
            status.innerHTML = 'Step 3 of 3 · <strong>Menu is live on every page ✓</strong>';
            const actions = m.querySelector('.kiln-modal-actions');
            actions.innerHTML = '<button class="kiln-btn-publish" id="kiln-menu-reload">Reload to see it</button>';
            actions.querySelector('#kiln-menu-reload').onclick = () => location.reload();
            return;
          }
        } catch { /* keep polling */ }
        if (Date.now() - started > 5 * 60 * 1000) { status.textContent = 'Still building. Watching continues in the background. Safe to close.'; return; }
        setTimeout(poll, 5000);
      };
      poll();
    } catch (err) {
      console.error('[kiln] menu', err);
      status.textContent = stopped(err, 'saved', typedIn(m, true)) || notDone(err.partly ? `The menu is on the first ${err.partly} pages. Press the button again for the others.` : 'The menu was not saved.', err);
    }
  };
}

// ─── People & access (admin only) ────────────────────────────────────────────

// Pull the editable sections out of a page's raw HTML (data-cms / -repeat / -menu),
// each with a short text snippet so admins can tell WHAT a key like "hiw2_body" is.
// DOMParser doesn't execute scripts, so parsing repo HTML here is inert.
function extractSections(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [], seen = new Set();
  doc.querySelectorAll('[data-cms],[data-cms-repeat],[data-cms-menu]').forEach(el => {
    const key = el.getAttribute('data-cms') || el.getAttribute('data-cms-repeat') || el.getAttribute('data-cms-menu');
    if (!key || seen.has(key)) return;
    seen.add(key);
    let snippet = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 44);
    if (!snippet && el.tagName === 'IMG') snippet = el.getAttribute('alt') || '(image)';
    out.push({ key, snippet });
  });
  return out;
}

// The site's .html pages, cached per panel-open. Folders in the scope expand to the
// pages they contain so "Choose sections" can group by real page.
let _sitePagesCache = null;
async function listSitePages() {
  if (_sitePagesCache) return _sitePagesCache;
  if (cfg.sandbox) {
    // The demo has no repository to list: this page, and the pages of the site it links to.
    const pages = new Set(pageFileCandidates(location.pathname, cfg.root || '').slice(0, 1));
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest(KILN_CHROME)) continue;
      let u;
      try { u = new URL(a.getAttribute('href'), location.href); } catch { continue; }
      if (u.origin === location.origin && /(\/|\.html)$/.test(u.pathname)) pages.add(pageFileCandidates(u.pathname, cfg.root || '')[0]);
    }
    _sitePagesCache = [...pages];
    return _sitePagesCache;
  }
  const tree = await state.gh.request('GET',
    `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch || 'main')}?recursive=1`);
  const pages = tree.tree.filter(t => t.type === 'blob' && t.path.endsWith('.html') && !t.path.startsWith('_templates/') && !t.path.startsWith('_blocks/'));
  const moved = await smallPages(pages.map(t => [t.path, t.size]), async (p) => (await getFile(state.gh, cfg.repo, p, cfg.branch || 'main')).text);   // an old address that leads on is no page
  _sitePagesCache = pages.map(t => t.path).filter(p => !moved.includes(p));
  return _sitePagesCache;
}

async function invitePanel() {
  _sitePagesCache = null;   // fresh each time the panel opens
  const m = modal(`
    <h3>People &amp; access</h3>
    <p class="kiln-dim" id="kiln-gstatus">Looking up who can sign in…</p>
    <div id="kiln-people-form" style="display:none">
      <label>Email <input type="email" id="kiln-p-email" placeholder="them@example.com"></label>
      <div class="kiln-2col">
        <label>Name <input type="text" id="kiln-p-name" placeholder="Claudia"></label>
        <label>Access (days) <input type="number" id="kiln-p-days" value="90" min="1" max="360"></label>
      </div>
      <label style="font-weight:normal;display:inline-flex;gap:6px;align-items:center;margin:2px 0 4px"><input type="checkbox" id="kiln-p-never"> ${PEOPLE_WORDS.never}</label>
      <div class="kiln-roles">
        <label class="kiln-role"><input type="radio" name="kiln-p-role" value="editor" checked>
          <span><strong>Editor</strong><br><small>Edits pages, images, posts.</small></span></label>
        <label class="kiln-role"><input type="radio" name="kiln-p-role" value="member">
          <span><strong>Member</strong><br><small>Views the members-only area and documents. Cannot edit. ${escapeHtml(ownerWords(PEOPLE_WORDS.membersRead, state.kept))}</small></span></label>
      </div>
      <label id="kiln-p-paths-wrap">${PEOPLE_WORDS.pagesLabel}
        <input type="text" id="kiln-p-paths" placeholder="${PEOPLE_WORDS.pagesPlaceholder}"></label>
      <p class="kiln-dim kiln-p-hint" id="kiln-p-paths-hint">${PEOPLE_WORDS.pagesHint}
        <button type="button" class="kiln-btn-pick" id="kiln-p-pick" aria-expanded="false">▾ Choose pages</button></p>
      <div id="kiln-p-pages" class="kiln-pick-box" style="display:none"></div>
      <label id="kiln-p-keys-wrap">${PEOPLE_WORDS.keysLabel}
        <input type="text" id="kiln-p-keys" placeholder="${PEOPLE_WORDS.keysPlaceholder}"></label>
      <p class="kiln-dim kiln-p-hint" id="kiln-p-keys-hint">${PEOPLE_WORDS.keysHint}
        <button type="button" class="kiln-btn-pick" id="kiln-p-keypick" aria-expanded="false">▾ Choose parts</button></p>
      <div id="kiln-p-keylist" class="kiln-pick-box" style="display:none"></div>
      <p class="kiln-dim kiln-p-hint" id="kiln-p-keys-trust">${escapeHtml(PEOPLE_WORDS.keysTrust)}</p>
      <div id="kiln-p-feat-wrap">
        <label style="margin-bottom:2px">Tools this editor can use
          <button type="button" class="kiln-btn-pick" id="kiln-p-reviewer" title="A comment-only seat: they review and leave comments, with no other tools">Reviewer preset</button></label>
        <div id="kiln-p-features" style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin:2px 0 8px"></div>
        <p class="kiln-dim kiln-p-hint">${escapeHtml(PEOPLE_WORDS.toolsHint)}</p>
        <label style="font-weight:normal;display:inline-flex;gap:6px;align-items:flex-start;margin:2px 0 4px;font-size:13px">
          <input type="checkbox" id="kiln-p-suggest" style="margin-top:2px">
          <span><strong>Suggest-only publishing.</strong> ${escapeHtml(PEOPLE_WORDS.suggest)}</span></label>
      </div>
      <p class="kiln-np-step" id="kiln-p-said" role="status"></p>
      <div class="kiln-modal-actions" style="justify-content:flex-start;margin-top:8px">
        <button class="kiln-btn-publish" id="kiln-p-add">Add person</button>
      </div>
      <div id="kiln-p-added" class="kiln-p-added" role="status" hidden></div>
      <div id="kiln-people-list" class="kiln-inv-list" style="margin-top:10px">Loading…</div>
    </div>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);

  // Feature checkboxes (which menu tools an editor may use). Defaults on: the
  // low-risk content tools; off: site-wide/structural tools.
  const FEATURES = [
    { v: 'pagesettings', label: 'Page settings', def: true },
    { v: 'history', label: 'History & restore', def: true },
    { v: 'draft', label: 'Save drafts', def: true },
    { v: 'newpost', label: 'New posts & pages', def: false },
    { v: 'schedule', label: 'Schedule publishing', def: false },
    { v: 'menu', label: 'Edit site menu', def: false },
    { v: 'theme', label: 'Theme (colors & fonts)', def: false },
    { v: 'findreplace', label: 'Find & replace', def: false },
    { v: 'makeeditable', label: 'Make things editable', def: false },
    { v: 'comments', label: 'Comments', def: false },
    // AI spends the owner's API credit, so the grant is opt-in — never a default.
    { v: 'ai', label: 'AI assist', def: false },
    { v: 'blocks', label: 'Add sections', def: false },
  ];
  m.querySelector('#kiln-p-features').innerHTML = FEATURES.map(f =>
    `<label style="font-weight:normal;display:inline-flex;gap:6px;align-items:center;font-size:12.5px;margin:0">
      <input type="checkbox" class="kiln-p-feat" value="${f.v}" ${f.def ? 'checked' : ''}> ${escapeHtml(f.label)}</label>`).join('');

  // Reviewer preset: a comment-only seat — the Comments tool and nothing else,
  // with the path/section scope cleared back to the defaults.
  m.querySelector('#kiln-p-reviewer').onclick = (e) => {
    e.preventDefault();
    m.querySelectorAll('.kiln-p-feat').forEach(c => { c.checked = c.value === 'comments'; });
    m.querySelector('#kiln-p-paths').value = '';
    m.querySelector('#kiln-p-keys').value = '';
    m.querySelector('#kiln-p-suggest').checked = false;
    m.dataset.mode = 'review';   // comment-only: the worker refuses every write for this seat
  };

  // Show the scope fields only when adding an editor.
  const scopeEls = ['#kiln-p-paths-wrap', '#kiln-p-paths-hint', '#kiln-p-keys-wrap', '#kiln-p-keys-hint', '#kiln-p-keys-trust', '#kiln-p-feat-wrap']
    .map(s => m.querySelector(s))
    // A site built from content files has no parts of pages to choose from, so the choice is not offered there.
    .filter(el => { const parts = cfg.mode === 'source' && el.id.startsWith('kiln-p-keys'); if (parts) el.style.display = 'none'; return !parts; });
  function syncRole() {
    const isEditor = m.querySelector('input[name="kiln-p-role"]:checked').value === 'editor';
    scopeEls.forEach(el => { el.style.display = isEditor ? '' : 'none'; });
    if (!isEditor) { m.querySelector('#kiln-p-pages').style.display = 'none'; m.querySelector('#kiln-p-keylist').style.display = 'none'; }
    else if (m.querySelector('#kiln-p-pages').style.display === 'none') m.querySelector('#kiln-p-pick').click();  // auto-open the page checklist
  }

  // "Choose sections" — checklist of editable fields, GROUPED BY PAGE. Pulls the
  // pages the editor is scoped to (or the whole site if unscoped) and lists each
  // page's sections under its own heading, plus a "whole page" catch-all per page.
  const keyPickBtn = m.querySelector('#kiln-p-keypick');
  keyPickBtn.onclick = async (e) => {
    e.preventDefault();
    const box = m.querySelector('#kiln-p-keylist');
    if (box.style.display !== 'none') { box.style.display = 'none'; keyPickBtn.setAttribute('aria-expanded', 'false'); return; }
    box.style.display = ''; keyPickBtn.setAttribute('aria-expanded', 'true');
    const input = m.querySelector('#kiln-p-keys');
    const selected = () => new Set(input.value.split(',').map(s => s.trim()).filter(Boolean));
    const writeBack = (v, on) => { const cur = selected(); if (on) cur.add(v); else cur.delete(v); input.value = [...cur].join(', '); };

    box.innerHTML = '<p class="kiln-dim" style="margin:6px 2px">Loading sections…</p>';
    // Resolve which pages to show sections for, honoring the page scope (folders expand).
    const thisPage = cfg.sandbox ? pageFileCandidates(location.pathname, cfg.root || '')[0] : state.page.path;
    let pages;
    try {
      const scope = m.querySelector('#kiln-p-paths').value.split(',').map(s => s.trim()).filter(Boolean);
      if (!scope.length) {
        pages = await listSitePages();
      } else {
        const all = await listSitePages();
        pages = [];
        for (const s of scope) {
          if (s.endsWith('.html')) { if (!pages.includes(s)) pages.push(s); }
          else all.filter(p => p === s || p.startsWith(s.replace(/\/$/, '') + '/')).forEach(p => { if (!pages.includes(p)) pages.push(p); });
        }
        if (!pages.includes(thisPage)) pages.unshift(thisPage);
      }
    } catch (err) { stopped(err); pages = [thisPage]; }
    const beyond = pages.length - 25;
    pages = pages.slice(0, 25);

    // Fetch each page's sections+snippets (current page parses its own source — no round-trip).
    const groups = [];
    for (const path of pages) {
      if (path === thisPage) { groups.push({ path, sections: extractSections(state.page.text) }); continue; }
      // the demo reads its other pages as a visitor would; a real site reads the files
      try { const f = cfg.sandbox ? { text: await (await fetch('/' + path)).text() } : await getFile(state.gh, cfg.repo, path, cfg.branch || 'main'); groups.push({ path, sections: extractSections(f.text) }); }
      catch (err) { groups.push({ path, sections: [], err: true }); if (signInOver) break; }
    }

    box.innerHTML = '';
    let any = false;
    for (const g of groups) {
      const head = document.createElement('div');
      head.className = 'kiln-pick-group';
      head.textContent = g.path + (g.path === thisPage ? '  · this page' : '');
      box.appendChild(head);
      if (g.err) { const p = document.createElement('p'); p.className = 'kiln-dim'; p.style.margin = '2px'; p.textContent = 'This page could not be read just now. Try again in a moment.'; box.appendChild(p); continue; }
      if (!g.sections.length) { const p = document.createElement('p'); p.className = 'kiln-dim'; p.style.margin = '2px'; p.textContent = 'No named sections.'; box.appendChild(p); continue; }
      any = true;
      const prefixes = [...new Set(g.sections.map(s => (s.key.match(/^[a-z0-9]+_/i) || [])[0]).filter(Boolean))];
      const opts = [
        ...prefixes.map(p => ({ v: p, label: `${p}∗`, snippet: `everything starting “${p}”` })),
        ...g.sections.map(s => ({ v: s.key, label: s.key, snippet: s.snippet })),
      ];
      for (const o of opts) {
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;gap:8px;align-items:baseline;font-size:12.5px;margin:0;padding:4px 2px';
        row.innerHTML = `<input type="checkbox" value="${escapeHtml(o.v)}" ${selected().has(o.v) ? 'checked' : ''} style="flex:none;align-self:center">
          <span style="flex:none;font-weight:600">${escapeHtml(o.label)}</span>
          ${o.snippet ? `<span class="kiln-dim" style="margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">“${escapeHtml(o.snippet)}${o.snippet.length >= 44 ? '…' : ''}”</span>` : ''}`;
        row.querySelector('input').onchange = (ev) => writeBack(o.v, ev.target.checked);
        box.appendChild(row);
      }
    }
    if (!any && !groups.some(g => g.sections.length)) box.innerHTML = '<p class="kiln-dim" style="margin:6px 2px">These pages have no named sections yet.</p>';
    if (beyond > 0) box.insertAdjacentHTML('beforeend', `<p class="kiln-dim" style="margin:6px 2px">${beyond === 1 ? '1 more page is' : `${beyond} more pages are`} not listed here. Choose fewer pages to see their parts.</p>`);
  };

  // "Choose pages" — checkbox list of the site's pages/folders, written back
  // into the comma-separated paths field (which stays hand-editable).
  const pagePickBtn = m.querySelector('#kiln-p-pick');
  pagePickBtn.onclick = async (e) => {
    e.preventDefault();
    const box = m.querySelector('#kiln-p-pages');
    if (box.style.display !== 'none') { box.style.display = 'none'; pagePickBtn.setAttribute('aria-expanded', 'false'); return; }
    box.style.display = ''; pagePickBtn.setAttribute('aria-expanded', 'true');
    box.innerHTML = '<p class="kiln-dim" style="margin:6px 2px">Loading pages…</p>';
    try {
      const all = await listSitePages(), pages = all.slice(0, 1000);
      const dirs = [...new Set(pages.filter(p => p.includes('/')).map(p => p.split('/')[0]))];
      const options = [...dirs.map(d => ({ v: d, label: `${d}/ (folder)` })), ...pages.map(p => ({ v: p, label: p }))];
      const input = m.querySelector('#kiln-p-paths');
      const selected = () => new Set(input.value.split(',').map(s => s.trim()).filter(Boolean));
      box.innerHTML = '';
      for (const o of options) {
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;gap:8px;align-items:center;font-size:12.5px;margin:0;padding:4px 2px';
        row.innerHTML = `<input type="checkbox" value="${escapeHtml(o.v)}" ${selected().has(o.v) ? 'checked' : ''}> ${escapeHtml(o.label)}`;
        row.querySelector('input').onchange = (ev) => {
          const cur = selected();
          if (ev.target.checked) cur.add(o.v); else cur.delete(o.v);
          input.value = [...cur].join(', ');
        };
        box.appendChild(row);
      }
      if (all.length > pages.length) box.insertAdjacentHTML('beforeend', `<p class="kiln-dim" style="margin:6px 2px">and ${all.length - pages.length} more: type a page’s name in the box above.</p>`);
    } catch (err) {
      box.innerHTML = `<p class="kiln-dim" style="margin:6px 2px">${escapeHtml(stopped(err) || notDone('The list of pages could not be read.', err))}</p>`;
    }
  };
  m.querySelectorAll('input[name="kiln-p-role"]').forEach(r => r.addEventListener('change', syncRole));
  syncRole();

  // "Never expires" disables the days field; the add handler then sends days:0 (indefinite).
  const neverCb = m.querySelector('#kiln-p-never');
  const daysInput = m.querySelector('#kiln-p-days');
  neverCb.addEventListener('change', () => { daysInput.disabled = neverCb.checked; });

  async function refreshPeople() {
    const status = m.querySelector('#kiln-gstatus');
    const form = m.querySelector('#kiln-people-form');
    if (cfg.sandbox) {
      // The form a site's owner fills in, with nobody behind it.
      status.textContent = demoSays('people');
      form.style.display = '';
      m.querySelector('#kiln-people-list').innerHTML = '';
      return;
    }
    try {
      const data = await ask(`/admin/people?repo=${encodeURIComponent(cfg.repo)}`);
      if (!data.googleConfigured) {
        status.innerHTML = 'To invite editors and members, add Google sign-in to your sign-in service: set '
          + '<code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> on it. The steps are in '
          + '<code>docs/google-sign-in.md</code>. People then sign in with their own Google account, '
          + 'with no passwords and no links to send.';
        form.style.display = 'none';
        return;
      }
      status.textContent = (await workerHealth())?.emailSignIn ? PEOPLE_WORDS.signInMail : PEOPLE_WORDS.signIn;
      form.style.display = '';
      // AI assist is a tool only where the site has an AI key. A worker that
      // says it has none: the box is not offered. One that says nothing (every
      // worker until it learns to) leaves the box as it was.
      if (data.aiConfigured === false) m.querySelector('.kiln-p-feat[value="ai"]')?.closest('label')?.remove();
      noteAi(data);   // and the owner's own AI buttons follow what it says
      const list = m.querySelector('#kiln-people-list');
      list.innerHTML = (data.people || []).length ? '' : '<p class="kiln-dim">Nobody yet. Add the first person above.</p>';
      for (const p of data.people || []) {
        const realPaths = (p.paths || []).filter(x => x && x !== '' && x !== '**');
        const keyScope = (p.keys || []).length ? ` · sections: ${p.keys.join(', ')}` : '';
        const scope = p.role === 'editor' ? ((realPaths.length ? realPaths.join(', ') : 'whole site') + keyScope) : '';
        const roleLabel = p.role === 'editor' && p.mode === 'suggest' ? 'editor · suggest-only'
          : p.role === 'editor' && p.mode === 'review' ? 'editor · review-only' : p.role;
        const row = document.createElement('div');
        row.className = 'kiln-inv-row';
        row.innerHTML = `<span><strong>${escapeHtml(p.name)}</strong>
          <small>${escapeHtml(p.email)} · ${escapeHtml(roleLabel)}${scope ? ' · ' + escapeHtml(scope) : ''} · ${p.days ? p.days + 'd' : 'never expires'}</small></span>
          <button class="kiln-btn-ghost">Remove</button>`;
        row.querySelector('button').onclick = async () => {
          try {
            await ask('/admin/people/remove', { method: 'POST', body: { repo: cfg.repo, email: p.email } });
          } catch (err) {
            status.textContent = stopped(err, 'removed') || notDone('That person was not removed.', err);
            return;
          }
          refreshPeople();
        };
        list.appendChild(row);
      }
    } catch (err) {
      // The list could not be read. That says nothing about Google sign-in, so the form is left as it is.
      status.textContent = stopped(err) || notDone('The list of people could not be read.', err);
    }
  }
  refreshPeople();

  m.querySelector('#kiln-p-add').onclick = async () => {
    const email = m.querySelector('#kiln-p-email').value.trim();
    const name = m.querySelector('#kiln-p-name').value.trim();
    const days = m.querySelector('#kiln-p-never').checked ? 0 : m.querySelector('#kiln-p-days').value;
    const role = m.querySelector('input[name="kiln-p-role"]:checked').value;
    const paths = m.querySelector('#kiln-p-paths').value.trim();
    const keys = m.querySelector('#kiln-p-keys').value.trim();
    const features = [...m.querySelectorAll('.kiln-p-feat:checked')].map(c => c.value);
    const suggestOnly = m.querySelector('#kiln-p-suggest').checked;
    const said = m.querySelector('#kiln-p-said');
    const lacks = missingPerson({ email });
    said.textContent = lacks ? lacks.say : '';
    if (lacks) { m.querySelector('#kiln-p-email').focus(); return; }
    if (cfg.sandbox) { m.querySelector('#kiln-people-list').innerHTML = `<p class="kiln-dim">${escapeHtml(demoShort('people'))}</p>`; return; }
    let data;
    try {
      data = await ask('/admin/people', { method: 'POST', body: { repo: cfg.repo, email, name, role, days, paths, keys, features,
        ...seatOf({ preset: m.dataset.mode, suggest: suggestOnly, features }) } });
    } catch (err) {
      // What was typed stays in the form.
      m.querySelector('#kiln-gstatus').textContent = stopped(err, 'added', typedIn(m)) || notDone('That person was not added.', err);
      return;
    }
    if (data.ok) {
      clearPerson(m);
      // How they get in: the one thing the owner has to pass on.
      const added = m.querySelector('#kiln-p-added');
      added.innerHTML = `<p>${escapeHtml(addedWords({ name, email }))}</p>
        <div><input type="text" readonly aria-label="The address to send" value="${escapeHtml(signInAddress(location.origin, cfg.entry))}"><button type="button" class="kiln-btn-publish">Copy</button></div>`;
      added.hidden = false;
      const adr = added.querySelector('input'), copy = added.querySelector('button');
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(adr.value); copy.textContent = 'Copied'; }
        catch { adr.focus(); adr.select(); }   // no clipboard here: selected, to copy by hand
      };
      added.scrollIntoView({ block: 'center' });   // on a phone the bar with Close stands over the lower edge
      refreshPeople();
    }
  };
}

// ─── History (per-page restore points) ───────────────────────────────────────

const histCache = new Map();   // sha → file text (avoid re-fetching per field/commit)
const histPaths = [];   // the files this page was before it got the address it has now, newest first (commitPager tells)
const pagesPast = () => commitPager(state.gh, cfg.repo, state.page.path, undefined, { onPath: (p) => { if (!histPaths.includes(p)) histPaths.push(p); } });
async function histFile(sha) {
  if (!histCache.has(sha)) histCache.set(sha, await textThen(sha));
  return histCache.get(sha);
}
/** The page's text at that change, wherever it was then, as it reads at the address it has now. */
async function textThen(sha) {
  const now = state.page.path, root = cfg.root ? cfg.root.replace(/\/+$/, '') + '/' : '';
  let none = null;
  for (const path of [now, ...histPaths.filter(p => p !== now)]) {
    try {
      const { text } = await getFile(state.gh, cfg.repo, path, sha);
      if (leadsAway(text)) continue;   // it was somewhere else then, and led there from here
      return path === now ? text : pageItself(text, { from: path.slice(root.length), to: now.slice(root.length), hosts: [location.host] });
    } catch (err) { if (err.status !== 404) throw err; none ||= err; }
  }
  throw none || Object.assign(new Error('not there then'), { status: 404 });
}

/** "hero_headline" → "hero headline", for the middle of a sentence (names.js). */
function humanizeKey(k) {
  return plainName(k);
}

/** Turn a commit message into something a layperson can read in a history list. */
function describeCommit(msg) {
  // A set of pages published as one commit reads the same on each of its pages (firstrun.js setCommitLine).
  const set = setCommitLine(msg);
  if (set) return set;
  const fresh = newWords(msg, state.page?.path);
  if (fresh) return fresh;
  const first = String(msg).split('\n')[0];
  let m;
  if ((m = first.match(/^Edit [^:]+: (.+?) \(via Kiln\)$/))) {
    const keys = [...new Set(m[1].split(', ').map(humanizeKey))];
    return 'Edited ' + keys.slice(0, 3).join(', ') + (keys.length > 3 ? ` and ${keys.length - 3} more` : '');
  }
  if ((m = first.match(/^Upload (\d+) file/))) return `Added ${m[1]} photo${+m[1] > 1 ? 's' : ''} or file${+m[1] > 1 ? 's' : ''}`;
  const to = movedIn(first), cutRoot = (p) => '/' + p.slice(cfg.root ? cfg.root.replace(/\/+$/, '').length + 1 : 0);
  if (to) return to.to === state.page?.path || histPaths.includes(to.to) ? `Changed this page’s address, which was ${cutRoot(to.from)}` : `Changed the links to ${cutRoot(to.from)}, which is at ${cutRoot(to.to)} now`;
  const event = pageEvent(first, state.page?.path);
  if (event) return event === 'gone' ? 'Deleted this page' : 'Brought this page back';
  // Another page's delete took the links to it out here, or its return put them back (page-links.js).
  if (deletedPath(first)) return `Took out the links to ${deletedPath(first)}, which was deleted`;
  if (broughtBackPath(first)) return `Put back the links to ${broughtBackPath(first)}`;
  if (tookSiteBack(first)) return first.replace(/ \(via Kiln\)$/, '');
  if (/^(Undo|Restore) .*\(via Kiln\)$/.test(first)) return 'Went back to an earlier version';
  if (/^Publish draft/.test(first)) return 'Published a saved draft';
  if (/^Publish scheduled/.test(first)) return 'A scheduled publish went live';
  return first.slice(0, 64);
}

/** The value a key currently has on the page (staged edit wins over live source). */
function currentValueFor(key, sourceVals) {
  const pend = state.pending.get(key);
  if (pend?.html !== undefined) return pend.html;
  return sourceVals[key];
}

/** A key's current DOM content, cleaned the way staging would write it. */
function currentDomHtmlFor(key) {
  const esc = CSS.escape(key);
  const rep = document.querySelector(`[data-cms-repeat="${esc}"]`);
  if (rep) return containerCleanHtml(rep).innerHTML;
  const el = document.querySelector(`[data-cms="${esc}"]`);
  return el ? baseHtml(el) : undefined;
}

/**
 * Apply a set of {key, value} changes to the LIVE page as a preview, with a
 * floating Keep/Cancel bar. Keep stages them as normal pending edits (published
 * with the Publish button, undoable with ⌘Z); Cancel puts everything back.
 * Nothing touches GitHub here.
 */
/** `whole`: a whole-page restore ({ sha, path, when, name, text }) that Keep leaves waiting for Publish (restore-page.js). */
function previewRestore(changes, label, note, removals = [], whole = null) {
  // One preview at a time: a second one puts the first away as its own Cancel does.
  document.querySelector('#kiln-previewbar #kiln-pv-cancel')?.click();
  document.getElementById('kiln-previewbar')?.remove();
  const applied = [];
  const waited = (key) => JSON.stringify(state.pending.get(key) ?? null);
  for (const { key, value, attrs } of changes) {
    const waits = waited(key);
    const target = elementForKey(key);
    if (target) beginKey(key, target);   // what Undo goes back to, should this be kept
    const before = value === undefined ? undefined : currentDomHtmlFor(key);
    if (value !== undefined && before === undefined) continue;              // section not on this page
    const el = value === undefined ? elementForKey(key) : applyKeyDom(key, value);
    if (!el) continue;
    // A swapped picture or a link's address (the demo's History keeps these too).
    let attrsBefore = null;
    if (attrs) {
      attrsBefore = {};
      for (const [name, v] of Object.entries(attrs)) {
        attrsBefore[name] = name === 'style' ? (ownStyle(el) ?? null) : el.getAttribute(name);
        if (name === 'style') showStyle(el, v); else el.setAttribute(name, v);
      }
    }
    el.classList.add('kiln-modified', 'kiln-flash');
    setTimeout(() => el.classList.remove('kiln-flash'), 1600);
    applied.push({ key, value, before, el, attrs, attrsBefore, waits });
    previewing.add(key);
  }
  // Sections that must DISAPPEAR for this restore (e.g. a gallery that publish
  // added): preview by hiding; Keep stages a removeSection op.
  const removed = [];
  const seenNodes = new Set();
  for (const key of removals) {
    const esc = CSS.escape(key);
    const el = document.querySelector(`[data-cms-repeat="${esc}"], [data-cms="${esc}"]`);
    const sec = el?.closest('.kiln-added') || (el?.hasAttribute('data-cms-repeat') ? el : null);
    if (!sec || seenNodes.has(sec)) continue;
    seenNodes.add(sec);
    const repKey = sec.querySelector('[data-cms-repeat]')?.getAttribute('data-cms-repeat')
      || sec.getAttribute('data-cms-repeat') || key;
    sec.style.display = 'none';
    removed.push({ node: sec, key: repKey });
  }
  if (!applied.length && !removed.length && !whole) return 0;
  if (applied.length || removed.length) {
    (applied[0]?.el || removed[0]?.node.previousElementSibling || document.body)
      .scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const bar = document.createElement('div');
  bar.id = 'kiln-previewbar';
  const nChanged = applied.length + removed.length;
  // This bar is the whole of going back: the page shows the older version,
  // and Keep leaves it there as unpublished edits. What it says after that is
  // what is left to do.
  // A whole-page restore may change no part that can be shown here: the bar still asks, with what goes back in its note.
  const shown = nChanged
    ? `<strong>Previewing</strong> ${label}. ${nChanged} section${nChanged > 1 ? 's' : ''} changed${removed.length ? ` (${removed.length} removed)` : ''}.`
    : `<strong>Going back to</strong> ${label}. ${RESTORE_NOTHING_SHOWN}`;
  bar.innerHTML = `<span>${shown}
    ${note ? `<small>${note}</small>` : ''} <small>Nothing is live yet. Keep it, then press Publish.</small></span>
    <button class="kiln-btn-ghost" id="kiln-pv-cancel">Cancel</button>
    <button class="kiln-btn-publish" id="kiln-pv-keep" title="Keep this on the page as unpublished edits">Keep</button>`;
  noticeColumn().appendChild(bar);
  bar.querySelector('#kiln-pv-keep').onclick = () => {
    previewing.clear();
    undoGroup(() => {
      for (const a of applied) {
        // Typed in while it was looked at: those words wait already, with what the older version brought.
        const now = state.pending.get(a.key), then = JSON.parse(a.waits);
        if (a.value !== undefined && (now?.html === undefined || now.html === then?.html)) stagePending(a.key, { html: a.value, whole: isListKey(a.key) });
        const attrs = Object.entries(a.attrs || {}).filter(([name]) => !now?.attrs || !(name in now.attrs) || now.attrs[name] === then?.attrs?.[name]);   // nor a picture chosen meanwhile
        if (attrs.length) stagePending(a.key, { attrs: Object.fromEntries(attrs) });
      }
      for (const r of removed) {
        const parent = r.node.parentElement, next = r.node.nextSibling;
        const op = cfg.sandbox ? null : { op: 'removeSection', key: r.key };
        if (op) state.pendingStructural.push(op);
        r.node.style.display = '';
        r.node.remove();
        undoBucket.steps.push({ structural: { node: r.node, op, html: null, removed: true,
          place: () => parent.insertBefore(r.node, next) } });
      }
      // A whole-page restore is remembered as one, so that Publish writes that
      // version's own text. Last in the group: Undo takes it away first, and
      // Redo brings it back once its parts are staged again.
      if (whole) {
        const keys = [...new Set([...(state.restoring?.keys || []), ...applied.map(a => a.key)])].filter(k => state.pending.has(k));
        const restoring = { ...whole, keys, removed: removed.map(r => r.key) };
        undoBucket.steps.push({ restoring, restoringBefore: state.restoring });
        state.restoring = restoring;
      }
    });
    refreshPublishButton();
    bar.remove();
    setStatus(whole ? RESTORE_KEPT : `Kept. Press Publish to make ${applied.length + removed.length > 1 ? 'these changes' : 'this change'} live.`, 'saved', { hold: 9000 });
  };
  bar.querySelector('#kiln-pv-cancel').onclick = () => {
    previewing.clear();
    for (const a of applied) {
      // Typed in while the older version was shown: those words wait for Publish, so they are what the page shows.
      const typed = waited(a.key) !== a.waits ? state.pending.get(a.key) : null;
      if (typed?.html !== undefined) applyKeyDom(a.key, typed.html); else if (a.value !== undefined) applyKeyDom(a.key, a.before);
      for (const [name, v] of Object.entries(a.attrsBefore || {})) {
        if (typed?.attrs && name in typed.attrs) continue;
        if (name === 'style') showStyle(a.el, v); else if (v === null) a.el.removeAttribute(name); else a.el.setAttribute(name, v);
      }
      if (!state.pending.has(a.key)) {
        const esc = CSS.escape(a.key);
        document.querySelectorAll(`[data-cms="${esc}"],[data-cms-repeat="${esc}"]`).forEach(n => n.classList.remove('kiln-modified'));
      }
    }
    for (const r of removed) r.node.style.display = '';
    bar.remove();
    setStatus('Preview canceled. The page is back to how it was.', 'idle');
  };
  return applied.length + removed.length || (whole ? 1 : 0);
}

// ─── Named versions (Figma-style restore points) ─────────────────────────────
// Stored as lightweight git tags `refs/tags/kiln/<unix-ts>-<slug>`, so they
// cost nothing, outlive Kiln itself, and ride the existing worker allowlist
// (POST /git/refs to create, GET /git/matching-refs/ to list; ref DELETE isn't
// allowlisted, so Kiln doesn't offer deletion).

function slugifyVersionName(name) {
  return plainAddress(name).slice(0, 40).replace(/-+$/, '');   // é becomes e, as in a page's address
}

/** 'refs/tags/kiln/1724000000-summer-menu' → { stamp, slug, name, date }; null if not ours. */
function parseVersionTag(ref) {
  const m = String(ref).match(/(?:^|\/)kiln\/(\d+)-([a-z0-9][a-z0-9-]*)$/);
  if (!m) return null;
  const stamp = parseInt(m[1], 10);
  return { stamp, slug: m[2], name: m[2].replace(/-/g, ' '), date: new Date(stamp * 1000) };
}

/**
 * History in the demo: this browser's publishes of this page, newest first,
 * each with the two ways back a real site offers. Both preview on the page
 * and are published like any other edit, so a visitor can publish twice and
 * get the first one back.
 */
function demoHistory(m) {
  const list = m.querySelector('#kiln-hist');
  const status = m.querySelector('#kiln-hist-status');
  const store = sandboxStore();
  const entries = store.history?.[sandboxPath()] || [];
  const published = store.pages?.[sandboxPath()] || {};
  list.insertAdjacentHTML('beforebegin', '<h4>Recent publishes</h4>');
  list.innerHTML = entries.length ? '' : `<p class="kiln-dim">${escapeHtml(DEMO_HISTORY_EMPTY)}</p>`;
  status.textContent = DEMO_HISTORY_NOTE;
  // Only what would change something: a part may already read that way.
  const needed = (changes) => changes.map((c) => {
    const out = { key: c.key };
    const now = state.pending.get(c.key)?.html ?? published[c.key]?.html;
    if (c.value !== undefined && c.value !== now) out.value = c.value;
    const el = elementForKey(c.key);
    for (const [name, v] of Object.entries(c.attrs || {})) {
      if (el && el.getAttribute(name) !== v) out.attrs = { ...(out.attrs || {}), [name]: v };
    }
    return out;
  }).filter(c => c.value !== undefined || c.attrs);
  const back = (changes, label) => {
    const todo = needed(changes);
    if (!todo.length) { status.textContent = 'The page already reads that way.'; return; }
    m.querySelector('.kiln-modal-x').click();
    if (!previewRestore(todo, label, '')) setStatus('Those parts are not on this page any more, so there is nothing to put back.', 'error');
  };
  [...entries].reverse().forEach((pub, i) => {
    const at = entries.length - 1 - i;
    const when = new Date(pub.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const what = escapeHtml(describeCommit(pub.message));
    const row = document.createElement('div');
    row.className = 'kiln-inv-row kiln-hist-row';
    row.innerHTML = `<span><strong>${what}</strong>
      <small>${i === 0 ? '<b class="kiln-hist-live">live now</b> · ' : ''}${escapeHtml(when)} · You</small></span>
      <span class="kiln-hist-acts">
        <button class="kiln-btn-ghost" data-act="undo" title="Put back just what this publish changed">${UNDO_ICON} Undo this change</button>
        ${i === 0 ? '' : '<button class="kiln-btn-ghost" data-act="restore" title="Every section back to how it was at this point">Go back to this</button>'}
      </span>`;
    row.querySelector('[data-act="undo"]').onclick = () => back(undoChanges(pub), `undo “${what}”`);
    const rBtn = row.querySelector('[data-act="restore"]');
    if (rBtn) rBtn.onclick = () => back(goBackChanges(entries, at), `the page as it was ${escapeHtml(when)}`);
    list.appendChild(row);
  });
  // The demo keeps only the newest publishes of each page, and says so.
  if (entries.length >= HISTORY_MAX) list.insertAdjacentHTML('afterend', `<p class="kiln-dim">${escapeHtml(DEMO_HISTORY_CAP)}</p>`);
}

/** `resume`: { sha, name } puts a name that was being typed back on that version's row (after signing in again). */
async function historyPanel(resume = null) {
  // A page built from content files has no file of its own to show versions of.
  if (!cfg.sandbox && !state.page.path) {
    modal(`
      <h3>Page history</h3>
      <p class="kiln-dim">This page is built from the site’s content files, and History can’t show their
      versions here yet. Every change you publish is still kept, and the site’s owner can bring any of them back.</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  const m = modal(`
    <h3>Page history</h3>
    <p class="kiln-dim">${historyIntro({ demo: !!cfg.sandbox })}</p>
    <p class="kiln-dim">${escapeHtml(cfg.sandbox ? DEMO_NOT_BROUGHT_BACK : NOT_BROUGHT_BACK)}</p>
    <div id="kiln-hist" class="kiln-inv-list">Loading…</div>
    <p class="kiln-np-step" id="kiln-hist-status"></p>
    ${takesWholeSiteBack() ? '<div class="kiln-modal-actions"><button type="button" class="kiln-btn-ghost" id="kiln-hist-site">The whole site…</button></div>' : ''}`);
  const status = m.querySelector('#kiln-hist-status');
  const site = m.querySelector('#kiln-hist-site');
  if (site) site.onclick = () => { m._kilnClose(); openWholeSite(); };

  if (cfg.sandbox) { demoHistory(m); return; }

  const list = m.querySelector('#kiln-hist');
  const spin = (msg) => { status.innerHTML = `<span class="kiln-spin"></span> ${msg}`; };
  // A way back is shown on the page itself, by the page's own styles and
  // scripts, with Cancel and Keep. (It used to be shown first in two frames
  // side by side with the scripts off, where a site that fades its sections
  // in as they are scrolled to showed them blank.)
  const closeHistory = () => m.querySelector('.kiln-modal-x')?.click();

  // Undo ONE publish: put back the sections it changed, leave everything since.
  async function undoCommit(c) {
    const parentSha = c.parents?.[0]?.sha;
    if (!parentSha) { status.textContent = 'This is the very first version. There’s nothing before it to go back to.'; return; }
    spin('Comparing with the version before it…');
    const before = readValues(await histFile(parentSha));
    const after = readValues(await histFile(c.sha));
    const changes = [], removals = [];
    for (const key of Object.keys(after)) {
      if (before[key] === undefined) { removals.push(key); continue; }   // that publish ADDED this — undo = remove it
      if (before[key] !== after[key]) changes.push({ key, value: before[key] });
    }
    if (!changes.length && !removals.length) {
      status.textContent = 'That publish didn’t change any section content on this page (it may have been photos or layout).';
      return;
    }
    const what = escapeHtml(describeCommit(c.commit.message));
    closeHistory();
    const n = previewRestore(changes, `undo “${what}”`, '', removals);
    if (!n) setStatus('Those sections aren’t on this page anymore, so there’s nothing to put back.', 'error');
  }

  // Whole-page: every section back to how it was at that version (a commit sha
  // from the list below, or a named version's tagged sha).
  // `at`: { when } as the list shows that version's time, or { name } for a named version.
  async function restoreVersion(sha, at) {
    const what = at.name ? `“${escapeHtml(at.name)}”` : escapeHtml(at.when);
    spin('Reading that version…');
    const thenText = await histFile(sha);
    const vals = readValues(thenText);
    const curVals = readValues(state.page.text);
    const changes = [], removals = [];
    for (const [key, value] of Object.entries(vals)) {
      if (currentValueFor(key, curVals) !== value) changes.push({ key, value });
    }
    let gone = 0;
    for (const key of Object.keys(curVals)) {
      if (vals[key] !== undefined) continue;
      // Kiln-added sections (galleries/events) get removed with the restore;
      // anything else that merely wasn't annotated back then stays as it is.
      const el = document.querySelector(`[data-cms-repeat="${CSS.escape(key)}"], [data-cms="${CSS.escape(key)}"]`);
      if (el?.closest('.kiln-added')) removals.push(key); else gone++;
    }
    // The whole file goes back, head included (restore-page.js): a version whose
    // title alone differs is a restore too. A person who may only suggest sends
    // the editable parts, since a suggestion can carry no more.
    const differs = differsFromNow(state.page.text, thenText);
    const suggest = isSuggestMode();
    if (!changes.length && !removals.length && (!differs || suggest)) {
      status.textContent = differs ? RESTORE_SUGGEST_NOTHING : 'The page already matches that version.';
      return;
    }
    const whole = differs && !suggest ? { sha, path: state.page.path, when: at.when || '', name: at.name || '', text: thenText } : null;
    const note = whole ? restoreNote(state.page.text, thenText, gone) : differs ? RESTORE_SUGGEST_NOTE : '';
    closeHistory();
    const n = previewRestore(changes, `the page as it was ${what}`, escapeHtml(note), removals, whole);
    if (!n) setStatus('Those sections aren’t on this page anymore, so there’s nothing to put back.', 'error');
  }

  async function loadNamedVersions() {
    const box = m.querySelector('#kiln-nv');
    if (!box) return;
    let refs = [];
    try {
      refs = await state.gh.request('GET', `/repos/${cfg.repo}/git/matching-refs/tags/kiln/`);
    } catch (err) {
      // The list of publishes below is read with the same sign-in and says what happened; once is enough.
      box.innerHTML = `<p class="kiln-dim">${escapeHtml(readFailure(err).kind === 'other' ? notDone('Named versions could not be read.', err) : 'Named versions could not be read.')}</p>`;
      return;
    }
    if (!Array.isArray(refs)) refs = [];
    const vers = refs.map(r => ({ ...parseVersionTag(r.ref), sha: r.object?.sha }))
      .filter(v => v.stamp && v.sha)
      .sort((a, b) => b.stamp - a.stamp);
    box.innerHTML = vers.length ? ''
      : '<p class="kiln-dim">No named versions yet. Hit ⭑ on any publish below to keep it findable.</p>';
    for (const v of vers) {
      const when = v.date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const row = document.createElement('div');
      row.className = 'kiln-inv-row';
      row.innerHTML = `<span><strong>${escapeHtml(v.name)}</strong>
        <small>${when} · ${escapeHtml(String(v.sha).slice(0, 7))}</small></span>
        <span class="kiln-hist-acts"><button class="kiln-btn-ghost" title="The whole page back to how it was in this named version">Go back to this</button></span>`;
      row.querySelector('button').onclick = () =>
        restoreVersion(v.sha, { name: v.name }).catch(err => { status.textContent = stopped(err) || notDone('That version could not be read.', err); });
      box.appendChild(row);
    }
  }

  // "⭑ Name" on a publish row → inline input → tag that commit.
  function nameVersionInline(row, c) {
    const acts = row.querySelector('.kiln-hist-acts');
    const form = document.createElement('span');
    form.className = 'kiln-nv-form';
    form.innerHTML = `<input type="text" class="kiln-nv-input" maxlength="40" placeholder="e.g. Summer menu">
      <button class="kiln-btn-ghost" data-nv="save">Save</button>
      <button class="kiln-btn-ghost" data-nv="cancel" aria-label="Cancel naming">✕</button>`;
    acts.style.display = 'none';
    acts.after(form);
    const input = form.querySelector('input');
    const closeForm = () => { form.remove(); acts.style.display = ''; };
    form.querySelector('[data-nv="cancel"]').onclick = closeForm;
    const save = async () => {
      const raw = input.value.trim();
      const slug = slugifyVersionName(raw);
      if (!slug) { status.textContent = 'Give it a name with letters from a to z, or numbers.'; input.focus(); return; }
      const btn = form.querySelector('[data-nv="save"]');
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const ref = `refs/tags/kiln/${Math.floor(Date.now() / 1000)}-${slug}`;
        await whileSending(() => state.gh.request('POST', `/repos/${cfg.repo}/git/refs`, { ref, sha: c.sha }));
        closeForm();
        status.textContent = `Saved as “${parseVersionTag(ref)?.name || raw}”. It’s in Named versions above.`;
        loadNamedVersions();
      } catch (err) {
        btn.disabled = false; btn.textContent = 'Save';
        status.textContent = err.status === 422
          ? 'A version with that name was just created. Try a slightly different name.'
          : stopped(err, 'saved', () => (input.isConnected && input.value.trim()
            ? { name: TYPED.version, text: input.value.trim(), keep: { where: 'version', sha: c.sha } } : null)) || notDone('The name was not saved.', err);
      }
    };
    form.querySelector('[data-nv="save"]').onclick = save;
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
    input.focus();
  }

  list.insertAdjacentHTML('beforebegin',
    '<h4>Named versions</h4><div id="kiln-nv" class="kiln-inv-list"><p class="kiln-dim">Loading…</p></div><h4>Recent publishes</h4>');
  loadNamedVersions();

  // Every publish is listed: the newest 20 first, then 20 more each time
  // "Show older versions" is pressed, down to the first version.
  const pager = pagesPast();
  let commits = [];
  try {
    commits = await pager.next();
  } catch (err) { list.textContent = ''; status.textContent = stopped(err) || notDone('The history could not be read.', err); return; }

  list.innerHTML = commits.length ? '' : '<p class="kiln-dim">No saved versions yet. They appear after your first publish.</p>';

  let shown = 0;
  const addRow = (c) => {
    const i = shown++;
    // The page was not there after a delete, and not before it was brought back (deleted-pages.js).
    const event = pageEvent(c.commit.message, state.page.path) || ([state.page.path, ...histPaths].includes(movedIn(c.commit.message)?.to) ? 'moved' : '');
    const div = document.createElement('div');
    div.className = 'kiln-inv-row kiln-hist-row';
    const when = new Date(c.commit.author.date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    div.innerHTML = `<span><strong>${escapeHtml(describeCommit(c.commit.message))}</strong>
      <small>${i === 0 ? '<b class="kiln-hist-live">live now</b> · ' : ''}${when} · ${escapeHtml(c.commit.author.name)}</small></span>
      ${event === 'gone' ? '' : `<span class="kiln-hist-acts">
        ${event ? '' : `<button class="kiln-btn-ghost" data-act="undo" title="Put back just what this publish changed">${UNDO_ICON} Undo this change</button>`}
        ${i === 0 ? '' : '<button class="kiln-btn-ghost" data-act="restore" title="The whole page back to how it was at this point">Go back to this</button>'}
        <button class="kiln-btn-ghost" data-act="name" title="Name this version so it’s easy to find and restore later">⭑ Name</button>
      </span>`}`;
    list.appendChild(div);
    if (event === 'gone') return;
    const uBtn = div.querySelector('[data-act="undo"]');
    if (uBtn) uBtn.onclick = () => undoCommit(c).catch(err => { status.textContent = stopped(err) || notDone('The two versions could not be compared.', err); });
    const rBtn = div.querySelector('[data-act="restore"]');
    if (rBtn) rBtn.onclick = () => restoreVersion(c.sha, { when }).catch(err => { status.textContent = stopped(err) || notDone('That version could not be read.', err); });
    div.querySelector('[data-act="name"]').onclick = () => nameVersionInline(div, c);
    if (resume && typeof resume.name === 'string' && resume.sha === c.sha) {
      nameVersionInline(div, c);
      div.querySelector('.kiln-nv-input').value = resume.name.slice(0, 40);
    }
  };
  commits.forEach(addRow);
  if (!commits.length) return;
  const older = olderVersionsControl(async () => { (await pager.next()).forEach(addRow); return !pager.done; }, FIRST_OF_PAGE);
  list.after(older.el);
  if (pager.done) older.end();
}

/**
 * "Show older versions" at the end of a History list. `load()` adds the next
 * page's rows and says whether more may follow; at the end a quiet line says
 * the list has reached the first version. While a page loads the button says
 * so and cannot be pressed again; a failed page says so and can be tried again.
 */
function olderVersionsControl(load, firstLine) {
  const el = document.createElement('div');
  el.className = 'kiln-hist-more';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'kiln-btn-ghost';
  btn.textContent = OLDER_LABEL;
  const note = document.createElement('p');
  note.className = 'kiln-dim';
  note.setAttribute('role', 'status');
  el.append(btn, note);
  const end = () => {
    const line = document.createElement('p');
    line.className = 'kiln-dim kiln-hist-first';
    line.textContent = firstLine;
    el.replaceChildren(line);
  };
  btn.onclick = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = OLDER_LOADING;
    note.textContent = '';
    try {
      if (!(await load())) { end(); return; }
    } catch (err) {
      const why = stopped(err);
      note.textContent = why ? `${OLDER_FAILED} ${why}` : notDone(OLDER_FAILED, err);
    }
    btn.disabled = false;
    btn.textContent = OLDER_LABEL;
  };
  return { el, end };
}

/**
 * Preview reverting one field to a past value: apply it to the live DOM (visible
 * preview), stage it as a pending edit, and let the user Publish or Undo. Both
 * before AND after a prior publish — it's just a staged field edit either way.
 */
function previewFieldRevert(key, value, histModal) {
  histModal?.remove();
  const n = previewRestore([{ key, value }], `“${escapeHtml(humanizeKey(key))}” from an earlier version`, '');
  if (!n) setStatus('That section isn’t on this page anymore', 'error');
}


/**
 * Per-section history: reached by clicking into a section and pressing the clock
 * button. Shows this one field's past versions (newest first) with an Undo that
 * PREVIEWS the change in the page before you keep it.
 */
async function fieldHistoryPanel(key, isRepeat = false) {
  if (state.active) commitEdit(state.active, state.active.getAttribute('data-cms'));
  const m = modal(`
    <h3>History for this section</h3>
    <p class="kiln-dim"><strong title="${escapeHtml(key)}">${escapeHtml(readableName(key))}</strong>: pick an earlier version to see it on
    the page, then keep it or cancel. ${isRepeat
      ? 'This is a set of blocks (rows share their fields), so history covers the whole set.'
      : 'Only this section changes.'}</p>
    <div id="kiln-fh" class="kiln-inv-list">Loading…</div>`);
  const box = m.querySelector('#kiln-fh');

  const rows = [];
  // Unpublished edit first (undo-before-publish).
  const pend = state.pending.get(key);
  const esc = CSS.escape(key);
  const liveEl = document.querySelector(`[data-cms="${esc}"], [data-cms-repeat="${esc}"]`);

  // The rows are drawn the same way wherever the versions come from.
  const draw = () => {
    box.innerHTML = '';
    if (pend && pend.html !== undefined && pend.html !== (rows[0] && rows[0].v)) {
      const r = document.createElement('div');
      r.className = 'kiln-inv-row';
      r.style.borderColor = 'rgba(251,191,36,.55)';
      r.innerHTML = `<span><span class="kiln-hist-prev">${histPreview(pend.html)}</span><small>your unpublished edit</small></span>
        <button class="kiln-btn-ghost">${UNDO_ICON} Undo this</button>`;
      r.querySelector('button').onclick = () => {
        state.pending.delete(key);
        // applyKeyDom handles both plain fields and repeat containers (which
        // need their editing handles re-wired after an innerHTML reset).
        if (rows[0] && rows[0].v !== undefined && rows[0].v !== null) applyKeyDom(key, rows[0].v);
        document.querySelectorAll(`[data-cms="${esc}"], [data-cms-repeat="${esc}"]`).forEach(n => n.classList.remove('kiln-modified'));
        refreshPublishButton(); m.remove();
        setStatus(`Your unpublished edit to “${readableName(key)}” is undone.`, 'saved');
      };
      box.appendChild(r);
    }
    if (!rows.length && !box.children.length) { box.innerHTML = '<p class="kiln-dim">No saved history for this section yet. It appears here after your first publish.</p>'; return; }
    rows.forEach(({ c, v, start }, i) => {
      const when = start ? '' : new Date(c.commit.author.date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      const r = document.createElement('div');
      r.className = 'kiln-inv-row';
      // Top row = what's live: its Undo goes back to the previous version.
      // Older rows: "Go back to this" previews that version. Everything previews
      // on the page first; nothing is live until Publish.
      const btnHtml = i === 0
        ? (rows.length > 1 ? `<button class="kiln-btn-ghost" title="Put this section back to the version before">${UNDO_ICON} Undo this change</button>` : '')
        : `<button class="kiln-btn-ghost">${UNDO_ICON} Go back to this</button>`;
      r.innerHTML = `<span><span class="kiln-hist-prev">${histPreview(v)}</span>
        <small>${i === 0 ? '<b class="kiln-hist-live">live now</b> · ' : ''}${start ? 'before your first publish' : `${when} · ${escapeHtml(c.commit.author.name)}`}</small></span>
        ${btnHtml}`;
      const btn = r.querySelector('button');
      if (btn) btn.onclick = () => previewFieldRevert(key, i === 0 ? rows[1].v : v, m);
      box.appendChild(r);
    });
  };

  if (cfg.sandbox) {
    // The demo's history of this part: this browser's publishes that changed it.
    const store = sandboxStore();
    const versions = partVersions(store.history?.[sandboxPath()] || [], key, store.pages?.[sandboxPath()]?.[key]?.html);
    for (const v of versions) rows.push({ c: { commit: { author: { date: v.ts, name: 'You' } } }, v: v.value, start: v.ts === null });
    draw();
    return;
  }
  // The page's publishes 20 at a time, as in the page's History; each page
  // read adds the versions where this section changed.
  const pager = pagesPast();
  const loadPage = async () => {
    const commits = await pager.next();
    const items = [];
    for (const c of commits) {
      // A change after which the page was not there (it was deleted, and is back) has no version of this part.
      const text = await histFile(c.sha).catch((err) => { if (err.status === 404) return null; throw err; });
      if (text !== null) items.push({ c, v: readValues(text)[key] });
    }
    addPartRows(rows, items);
  };
  try {
    await loadPage();
    draw();
    if (!rows.length) return;
    const older = olderVersionsControl(async () => { await loadPage(); draw(); return !pager.done; }, FIRST_OF_PART);
    box.after(older.el);
    if (pager.done) older.end();
  } catch (err) { box.innerHTML = `<p class="kiln-dim">${escapeHtml(stopped(err) || notDone('The history could not be read.', err))}</p>`; }
}

function histPreview(html) {
  return escapeHtml((new DOMParser().parseFromString(html, 'text/html').body.textContent || '').trim().slice(0, 80)) || '<em>(empty)</em>';
}

// ─── Page settings (title + meta description) ────────────────────────────────

/** What both cards of Page settings show that is not typed there: the site's name and icon, and the page's address. */
function lookedAt(address = '') {
  const meta = (name) => document.querySelector(`head meta[property="${name}"], head meta[name="${name}"]`)?.getAttribute('content')?.trim() || '';
  let at = location.origin + location.pathname;
  try { if (address) at = new URL(address, at).href; } catch { /* unreadable: where the page is open */ }
  return { address: at, site: meta('og:site_name'), icon: document.querySelector('head link[rel~="icon"][href]')?.href || '' };
}

/** A picture's address as this browser can load it: the site's own is taken from where the site is open, whatever address the page writes. */
function shownPicture(address) {
  if (!address) return '';
  try { const u = new URL(address, location.href); return state.sharedHere?.get(u.pathname) || (/^\/assets\//.test(u.pathname) && /^https?:$/.test(u.protocol) ? location.origin + u.pathname : u.href); } catch { return ''; }
}

/** "Choose a picture…" for the link somebody shares: the picture, the part of it that shows, and `put({ url, base64 })`. */
function pickShared(say, put) {
  pickPicture('The picture for shared links', say, async (bmp, over) => {
    const cut = await askCrop({ modal: over, bmp, place: SHARED.w / SHARED.h, named: 'For a shared link', title: 'Which part shows', button: 'Use this part' });
    if (cut) put(await sharedFile(bmp, cut));
  });
}

/**
 * A picture from this device or one of the site's, handed to `take(bmp, over)`
 * (`over`: opens a dialog over this one). The panel it was opened from is set
 * aside meanwhile, as it is.
 */
function pickPicture(title, say, took) {
  const over = (html, opts = {}) => { const d = modal(html, { ...opts, over: true }); d.classList.add('kiln-keeps-edit'); return d; };
  const take = (bmp) => took(bmp, over);
  const unread = 'That picture could not be read. Choose a JPEG, PNG or WebP picture.';
  openImagePicker({
    modal: over, title,
    upload: () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => { if (input.files[0]) createImageBitmap(input.files[0]).then(take).catch((err) => { console.warn('[kiln] picture', err); say(unread); }); };
      input.click();
    },
    choose: (image) => { urlToBitmap(image.url).then(take).catch((err) => { console.warn('[kiln] picture', err); say(unread); }); },
    request: cfg.sandbox ? null : (method, at) => state.gh.request(method, at),
    stopped, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '',
    paths: mode === 'editor' ? (state.scope?.paths || null) : null,
    pageImages,
  });
}

// ─── The site's icon ─────────────────────────────────────────────────────────

/** Its owner's, on a site whose pages are files: it is a line in the head of each of them. */
/** A page built from content files: "New", "Page settings" and "History" work on its entries. Asked by the round button's menu and by the top bar. */
function onEntries() { return !cfg.sandbox && !state.page?.path && (sourceEntriesOn || reactFiles()); }
function newHere() { return onEntries() ? newEntryPanel({ collection: state.pageEntry?.collection }) : newContent(); }
function historyHere() { return onEntries() ? sourceHistoryPanel() : historyPanel(); }
function settingsHere() { return onEntries() ? sourcePageSettings() : pageSettingsPanel(); }

function offersSiteIcon() { return mode === 'admin' && !cfg.sandbox && cfg.mode !== 'source'; }

function siteIconPanel() {
  const m = modal(iconHtml), $ = (id) => m.querySelector('#kiln-icon-' + id), status = $('status'), seen = lookedAt();
  const host = location.host.replace(/^www\./, ''), now = { title: document.title || host, site: seen.site || host, host };
  let files = null, stamp = '';   // one name for one picture, so that a second press goes on where the first one stopped
  const show = () => {
    showIcon(m, { ...now, at: (px) => (files ? files.find(f => f.px === px).url : px === 180 ? document.querySelector('head link[rel~="apple-touch-icon"][href]')?.href || seen.icon : seen.icon) });
    $('go').disabled = !files;
    $('pick').textContent = files || seen.icon ? 'Another picture…' : 'Choose a picture…';
  };
  show();
  $('pick').onclick = () => pickPicture('The picture for the site’s icon', (says) => { status.textContent = says; }, async (picked, over) => {
    const { width: w, height: h } = picked;
    let part = { x: 0, y: 0, w, h };
    if (Math.abs(w / h - 1) > 0.03) {
      part = await askCrop({ modal: over, bmp: picked, place: 1, named: 'For an icon', title: 'Which part shows', button: 'Use this part' });
      if (!part) return;
    }
    // "The whole picture" keeps a wide mark whole, with space around it (site-icon-panel.js fitted).
    files = iconFiles(picked, part); stamp = Date.now().toString(36); status.textContent = '';
    show();
  });
  $('go').onclick = async () => {
    const branch = cfg.branch || 'main';
    $('go').disabled = $('pick').disabled = true;
    try {
      const done = await whileSending(() => saveIconEverywhere({ gh: state.gh, repo: cfg.repo, branch, root: cfg.root || '', here: state.page.path || '', files, stamp, onStep: (s) => { status.textContent = iconStep(s); } }));
      status.textContent = iconSaved(done);
      if (done.err) $('go').disabled = false;
      if (!done.commit) return;
      const here = done.changed.find(c => c.path === state.page.path);
      if (here) {
        if (state.page.text !== undefined) await loadPageSource();
        journalAdd({ type: 'compare', target: location.pathname, expect: djb2(here.text), desc: 'Site icon', sha: done.commit.sha });
      }
      // This tab shows it at once.
      for (const l of document.querySelectorAll('head link[rel~="icon"]')) l.remove();
      const l = document.head.appendChild(document.createElement('link'));
      l.rel = 'icon'; l.href = files[0].url;
    } catch (err) {
      console.error('[kiln] site icon', err);
      status.textContent = stopped(err, 'saved') || notDone('The icon was not saved.', err);
      $('go').disabled = false;
    } finally { $('pick').disabled = false; }
  };
}

/**
 * The page's settings written as one change with what goes along: the picture
 * for shared links, and the site's sitemap when the page is kept out of search
 * engines, or shown to them again. Answers { unchanged } or { text, commit }.
 */
async function publishSettings(changes, picture) {
  const path = state.page.path, branch = cfg.branch || 'main', message = `Page settings: ${path} (via Kiln)`;
  if (!picture && changes.hidden === undefined) return editFile(state.gh, cfg.repo, path, branch, (text) => editHead(text, changes), message);
  const root = cfg.root ? cfg.root.replace(/^\/+|\/+$/g, '') + '/' : '';
  let text;
  const done = await commitFresh(state.gh, cfg.repo, branch, async ({ list, read }) => {
    const file = await read(path);
    text = editHead(file.text, changes);
    if (text === file.text) return { files: [] };
    const files = [{ path, text: (file.bom ? '\ufeff' : '') + text }];
    if (picture) files.push({ path: picture.path, base64: picture.base64 });
    if (changes.hidden !== undefined) {
      const all = await list(), rel = path.slice(root.length);
      // GitHub names only a part of a very large repository's files: the sitemap is left alone then.
      if (!all.truncated) {
        const there = new Map(all.tree.filter(t => t.type === 'blob').map(t => [t.path, t.sha]));
        files.push(...changes.hidden ? await sitemapWithout({ there, read, root, rel }) : await sitemapAlong({ there, read, root, add: [{ rel, html: text }] }));
      }
    }
    return { files, message };
  });
  return done.commit ? { text, commit: done.commit } : { unchanged: true };
}

function pageSettingsPanel() {
  // A page built from content files has no file of its own to change.
  if (!cfg.sandbox && !state.page.path) {
    modal(`
      <h3>Page settings</h3>
      <p class="kiln-dim">This page’s title and description come from the site’s own files, so they can’t be
      changed here. Ask the site’s owner.</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  const cur = readHead(state.page.text);
  const listed = cfg.mode !== 'source';   // whether Search & jump has "Deleted pages" (palette.js)
  const top = cfg.root ? cfg.root.replace(/^\/+|\/+$/g, '').length + 1 : 0;
  // A page for members only is seen by no search engine, and a link to it shows the sign-in page.
  const open = !inMembersArea(location.pathname);
  const moves = mode === 'admin' && listed && !cfg.sandbox ? addressRow(state.page.path.slice(top), escapeHtml) : '';
  const m = modal(`
    <h3>Page settings: ${escapeHtml(state.page.path)}</h3>
    <label>Page title (browser tab + search results)
      <input type="text" id="kiln-ps-title" value="${escapeHtml(cur.title)}"></label>
    <label>Description (search results${cur.shareDescription === null ? ' &amp; link previews' : ''})
      <input type="text" id="kiln-ps-desc" value="${escapeHtml(cur.description)}" maxlength="200"></label>
    ${cur.shareTitle === null ? '' : `<label>Title when the page is shared
      <input type="text" id="kiln-ps-sharetitle" value="${escapeHtml(cur.shareTitle)}"></label>`}
    ${cur.shareDescription === null ? '' : `<label>Description when the page is shared
      <input type="text" id="kiln-ps-sharedesc" value="${escapeHtml(cur.shareDescription)}" maxlength="300"></label>`}
    ${open && mode === 'admin' ? `<label class="kiln-check"><input type="checkbox" id="kiln-ps-hidden"${cur.hidden ? ' checked' : ''}> Keep this page out of search engines</label>` : ''}
    ${open ? lookHtml({ picks: true }) : ''}
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-ps-go">Publish</button>
    </div>
    <p class="kiln-np-step" id="kiln-ps-status"></p>
    ${moves ? `<hr class="kiln-hr">${moves}` : ''}
    ${mode === 'admin' ? `<hr class="kiln-hr"><h4>Danger zone</h4>
      <div class="kiln-inv-row" style="border-color:#fecaca">
        <span><strong>Delete this page</strong><small>Removes ${escapeHtml(state.page.path)} from the site.${listed ? ' Deleted pages, in Search &amp; jump, can bring it back.' : ''}</small></span>
        <button class="kiln-btn-ghost" id="kiln-ps-del">Delete page…</button>
      </div>` : ''}`);
  const boxes = { title: 'title', description: 'desc', shareTitle: 'sharetitle', shareDescription: 'sharedesc' };
  const inBoxes = () => Object.fromEntries(Object.entries(boxes).map(([k, id]) => [k, m.querySelector('#kiln-ps-' + id)?.value]));
  const first = inBoxes(), status = m.querySelector('#kiln-ps-status'), tick = m.querySelector('#kiln-ps-hidden');
  let picture;   // undefined: as it is, null: taken off, or the new one { url, base64, path }
  const seen = open ? lookedAt(saysOfItself(state.page.text).address) : null;
  const look = () => {
    if (!open) return;
    const now = inBoxes();
    drawLook(m, { ...seen, ...now, hidden: tick ? tick.checked : cur.hidden, picture: picture === undefined ? shownPicture(cur.ogImage) : picture?.url || '' });
  };
  look();
  m.addEventListener('input', look);
  m.addEventListener('change', look);
  if (open) {
    m.querySelector('[data-look-pick]').onclick = () => pickShared((says) => { status.textContent = says; }, (made) => {
      const name = placeOf(hrefOf(state.page.path.slice(top)), 'index.html').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'home';
      picture = { ...made, path: `${cfg.root ? cfg.root.replace(/^\/+|\/+$/g, '') + '/' : ''}assets/uploads/shared-${name}-${Date.now().toString(36)}.jpg` };
      status.textContent = '';
      look();
    });
    m.querySelector('[data-look-off]').onclick = () => { picture = cur.ogImage ? null : undefined; look(); m.querySelector('[data-look-pick]').focus({ preventScroll: true }); };
  }
  m.querySelector('#kiln-ps-go').onclick = async () => {
    // Only what was changed is written: whatever else the page says, and whatever somebody saved meanwhile, stays.
    const sent = inBoxes(), sentPicture = picture;   // what is typed while it is being saved is for the next press
    const changes = Object.fromEntries(Object.entries(sent).filter(([k, v]) => v !== first[k]));
    if (tick && tick.checked !== cur.hidden) changes.hidden = tick.checked;
    // The services that show a shared link fetch the picture themselves, so its whole address is written.
    if (picture !== undefined) changes.ogImage = picture && wholeAddress(`/${picture.path.slice(top)}`, new URL(seen.address).origin);
    if (cfg.sandbox) { status.textContent = demoSays('pagesettings'); return; }
    status.textContent = 'Publishing…';
    try {
      if (!Object.keys(changes).length) { status.textContent = 'Nothing changed.'; return; }
      const result = await whileSending(() => publishSettings(changes, picture));
      if (result.unchanged) { status.textContent = 'Nothing changed.'; return; }
      if (picture) (state.sharedHere ||= new Map()).set(new URL(changes.ogImage, location.href).pathname, picture.url);
      if (picture === sentPicture) picture = undefined;
      await loadPageSource();
      Object.assign(cur, readHead(state.page.text));
      Object.assign(first, sent);
      journalAdd({ type: 'compare', target: location.pathname, expect: djb2(result.text), desc: 'Page settings', sha: result.commit?.sha });
      status.textContent = 'Saved ✓ You can close this. Kiln will say when it is live.';
    } catch (err) { status.textContent = stopped(err, 'published', typedIn(m)) || notDone('The settings were not published.', err); }
  };
  wireAddress(m, { gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '', path: state.page.path, modal, escapeHtml, stopped, notDone, sending: whileSending, takes: TAKES,
    waiting: () => state.pending.size + state.pendingSource.size + state.pendingStructural.length + state.pendingBinaries.size > 0,
    draft: () => draftOfPage({ gh: state.gh, repo: cfg.repo, path: state.page.path, branch: cfg.branch || 'main', pageText: state.page.text }),
    ask: cfg.worker ? (body) => ask('/page/moved', { method: 'POST', body }).then(data => ({ ok: true, data }), err => ({ ok: false, status: err.status })) : null,
    // What is typed here from now on goes to the page where it is.
    done: ({ path, href, sha }) => { _sitePagesCache = null; forgetPages(); histCache.clear(); state.page.path = path; loadMovedPage(path); journalAdd({ type: 'url', target: href, desc: `“${saidAddress(href)}”`, sha }); } });
  const delBtn = m.querySelector('#kiln-ps-del');
  if (delBtn) delBtn.onclick = async () => {
    const status = m.querySelector('#kiln-ps-status');
    // One dialog of the editor's own (own-dialogs.js): what happens, and the
    // file's name typed into it before the button does anything.
    // What leads to it is looked up first: the question offers to take that out too (page-links.js).
    const what = { gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '', path: state.page.path, hosts: [location.host] };
    delBtn.disabled = true;
    status.textContent = 'Looking for links to this page…';
    const { links, lead } = listed ? await whatLeadsHere(what) : {};
    delBtn.disabled = false;
    status.textContent = '';
    if (!m.isConnected) return;
    const asked = await askFirst(modal, ownDialogCopy('delete-page', { path: state.page.path, listed, links, lead }));
    if (!asked) return;
    status.textContent = 'Deleting…';
    (async () => {
      try {
        const file = await getFile(state.gh, cfg.repo, state.page.path, cfg.branch || 'main');
        const took = listed ? await whileSending(() => deleteWithLinks({ ...what, links: !!asked.ticked, forward: asked.picked || '' })) : null;
        if (!took) await whileSending(() => state.gh.request('DELETE', `/repos/${cfg.repo}/contents/${state.page.path.split('/').map(encodeURIComponent).join('/')}`,
          { message: `Delete ${state.page.path} (via Kiln)`, sha: file.sha, branch: cfg.branch || 'main' }));
        // The page is gone, so the panel that offered Publish and Delete for it
        // goes too. One dialog says what happens next (own-dialogs.js), and
        // however it is put away the person leaves for the home page.
        if (cfg.worker) ask('/page/moved', { method: 'POST', body: { repo: cfg.repo, from: state.page.path, gone: true } }).catch(() => {});   // comments on it wait for nobody any more
        const gone = ownDialogCopy('page-deleted', { path: state.page.path, listed, took });
        if (m.isConnected) m._kilnClose();
        // "Bring it back" there leaves them where they are: on the page, which is a page again.
        tell(modal, gone, () => bringPageBack({ ...deletedDeps(), at: location.pathname }, { path: state.page.path, blob: file.sha, sha: took?.commit.sha })
          .catch(err => notDone(NOT_BROUGHT_BACK_LEAD, err))).then((did) => { if (did !== 'other') location.href = '/'; });
      } catch (err) { status.textContent = stopped(err, 'deleted') || notDone('The page was not deleted.', err); }
    })();
  };
}

/** The page's file as it is at its new address, for as long as this tab stays at the old one. */
async function loadMovedPage(path) {
  try { state.page = { ...state.page, ...await getFile(state.gh, cfg.repo, path, cfg.branch || 'main'), path }; }
  catch (err) { console.warn('[kiln] the page could not be read at its new address', err); }
}

/**
 * What the question before a delete offers: `links`, the menu and the list of
 * posts the page can be taken out of, and `lead`, the pages its address can
 * lead to, where the site's host can do that. Either is null when there is
 * nothing to offer, or when it could not be read: the page can be deleted all
 * the same.
 */
async function whatLeadsHere(what) {
  const root = what.root.replace(/^\/+|\/+$/g, ''), rel = what.path.slice(root ? root.length + 1 : 0);
  try {
    const [site, heads] = await Promise.all([lookAtSite({ ...what, root: root ? root + '/' : '' }),
      within(fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }), 5000).then(r => r?.headers || null, () => null)]);
    const links = await linksOffered({ ...what, text: state.page.text, site }).catch(() => null);
    const alone = rel !== 'index.html' && !site.files.has(besideIt(rel));   // (about.html beside about/index.html: the other answers there)
    let asks = alone && site.whole && readsForwards({ files: site.files, host: location.hostname, heads });
    // Not offered where it could not be done: an address such a file cannot name, or one the site has lines of its own for.
    if (asks) asks = canForward(site.files.has(FORWARDS_FILE) ? (await getFile(what.gh, what.repo, (root ? root + '/' : '') + FORWARDS_FILE, site.head.sha)).text : '', rel);
    return { links, lead: asks ? forwardChoices(site.pages, rel, hrefOf) : null };
  } catch { return { links: null, lead: null }; }
}

/** An address as a person reads it: “/über uns.html”, not its coded form. For text only, never for markup. */
function saidAddress(url) { try { return decodeURI(url); } catch { return url; } }

/** What deleted-pages.js needs of the editor, for its list and for "Bring it back" right after a delete. */
function deletedDeps() {
  return { gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '', hosts: [location.host], modal, escapeHtml, stopped, notDone, today: state.page?.path ? state.page.text : '',
    sending: whileSending, schedules: fetchScheduled,
    watch: ({ url, text, sha, still }) => {
      _sitePagesCache = null;
      forgetPages();
      journalAdd({ type: text === null ? 'url' : 'compare', target: url, ...(text === null ? {} : { expect: djb2(text) }), desc: saidAddress(url), sha,
        going: `Brought back. “${saidAddress(url)}” is going live, ${BACK_WITHIN}`, ...(still ? { notYet: Date.now() + 90000 } : {}) });
    } };
}

// ─── The whole site back to an earlier day (whole-site.js) ───────────────────

function takesWholeSiteBack() { return offersWholeSite({ mode, gh: state.gh, sandbox: cfg.sandbox, source: cfg.mode === 'source' }) && !!state.page?.path; }

function openWholeSite() {
  const at = { gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '' };
  const here = state.page.path;
  /** The page this is open on may be another one now: read again, and watched until the site shows it. */
  const again = async (sha) => {
    _sitePagesCache = null;
    forgetPages();
    try {
      await loadPageSource();
      journalAdd({ type: 'compare', target: location.pathname, expect: djb2(state.page.text), desc: 'The whole site', sha });
    } catch (err) { console.warn('[kiln] the page could not be read again', err); }
  };
  wholeSitePanel({ ...at, modal, escapeHtml, stopped, notDone, sending: whileSending, describe: (msg) => changeSaid(msg, { root: cfg.root || '', keyName: humanizeKey }),
    waiting: () => state.pending.size + state.pendingSource.size + state.pendingStructural.length + state.pendingBinaries.size > 0,
    done: async ({ commit, look, when, before }) => {
      const gone = look.gone.includes(here);
      if (!gone) await again(commit.sha);
      const did = await tell(modal, siteBackCopy({ when, look, here }), async () => {
        try {
          const r = await whileSending(() => undoSiteBack({ ...at, commit: commit.sha, before }));
          if (!r.ok) return CANNOT[r.reason];
          await again(r.commit.sha);
          setStatus('Undone. The site is as it was before.', 'saved', { hold: 12000 });
          return '';
        } catch (err) { return stopped(err, 'undone') || notDone('That was not undone.', err); }
      });
      if (did !== 'other') location.href = gone ? '/' : location.pathname;
    } });
}

// ─── The check of the whole site (site-check.js), for the same people ────────

function openSiteCheck() {
  const root = (cfg.root || '').replace(/^\/+|\/+$/g, '');
  siteCheckPanel({ gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root, hosts: [location.host], modal, escapeHtml, stopped, notDone, sending: whileSending,
    waiting: (path) => path === state.page?.path && state.pending.size + state.pendingSource.size + state.pendingStructural.length + state.pendingBinaries.size > 0,
    open: (rel) => { location.href = hrefOf(rel); },
    wrote: async ({ commit, pages }) => {
      if (!pages.includes(state.page?.path)) return;
      try { await showReplaced(); } catch (err) { console.warn('[kiln] the page could not be read again', err); return; }
      journalAdd({ type: 'compare', target: location.pathname, expect: djb2(state.page.text), desc: 'The link', sha: commit.sha });
    } });
}

// ─── Find & replace (site-wide) ──────────────────────────────────────────────

/** After a replacement, or another save that wrote this page's file: this page still shows, and still edits, the words from before. It is read again and shows what its file says now; what waits for Publish stays as it is. */
async function showReplaced() {
  const was = state.baseline || {};
  await rereadPage();
  for (const [key, value] of Object.entries(state.baseline)) if (typeof value === 'string' && value !== was[key] && !state.pending.has(key)) applyKeyDom(key, value);
}

function findReplacePanel() {
  const m = modal(`
    <h3>Find &amp; replace across the site</h3>
    <label>Find <input type="text" id="kiln-fr-find" placeholder="Old phone number, name, address…"></label>
    <label>Replace with <input type="text" id="kiln-fr-repl"></label>
    <p class="kiln-dim kiln-fr-rule">This changes the words a visitor reads or hears, on every page. Capitals count: “Tea” does not find “tea”.</p>
    <div class="kiln-modal-actions" style="justify-content:flex-start">
      <button class="kiln-btn-publish" id="kiln-fr-scan">Preview matches</button>
    </div>
    <div id="kiln-fr-out" class="kiln-inv-list" style="margin-top:8px"></div>
    <p class="kiln-np-step" id="kiln-fr-status"></p>`);
  const status = m.querySelector('#kiln-fr-status');
  m.querySelector('#kiln-fr-scan').onclick = async () => {
    const find = m.querySelector('#kiln-fr-find').value;
    const repl = m.querySelector('#kiln-fr-repl').value;
    const out = m.querySelector('#kiln-fr-out');
    if (!find || find.length < 2) { status.textContent = 'Type at least 2 characters to find.'; return; }
    if (cfg.sandbox) { status.textContent = demoSays('findreplace'); return; }
    status.textContent = 'Scanning every page…';
    out.innerHTML = '';
    // The matches of an earlier preview go with it: only what is on show can be replaced.
    m.querySelectorAll('.kiln-fr-act').forEach(old => old.remove());
    try {
      // Every page is read once here; "Replace" then saves every page with
      // a match as one change, or none (find-replace.js). Only words a visitor
      // reads or hears are matched: `left` counts the other places that hold
      // the word (addresses, style names, scripts), which are not changed.
      const branch = cfg.branch || 'main';
      const looked = await findEverywhere({ gh: state.gh, repo: cfg.repo, branch, find, getFile,
        onStep: ({ done, of }) => { status.textContent = `Scanning… ${done}/${of}`; } });
      const { hits, left } = looked, rest = notSearchedText(looked);
      if (!hits.length) { status.textContent = noMatchText(find, left) + rest; return; }
      // The preview says what would happen before anything does: for each page how
      // many places, and the first few with the words around them, now and after.
      const shown = (s, word) => `${escapeHtml(s.pre)}<mark>${escapeHtml(word)}</mark>${escapeHtml(s.post)}`;
      const nPlaces = (n) => (n === 1 ? '1 place' : `${n} places`);
      out.innerHTML = hits.map(h => `<div class="kiln-inv-row"><span>${escapeHtml(h.path)}</span><small>${nPlaces(h.count)}</small></div>
        <div class="kiln-fr-places">${h.samples.map(s => `<div class="kiln-fr-place">${s.where ? `<small>${escapeHtml(s.where)}</small>` : ''}
          <div><span>Now</span> ${shown(s, find)}</div><div><span>After</span> ${shown(s, repl)}</div></div>`).join('')}
          ${h.count > h.samples.length ? `<small>and ${h.count - h.samples.length} more on this page</small>` : ''}</div>`).join('');
      const count = hits.reduce((n, h) => n + h.count, 0);
      status.textContent = previewText(find, count, hits.length, left) + rest;
      const act = document.createElement('div');
      act.className = 'kiln-modal-actions kiln-fr-act';
      act.innerHTML = `<button class="kiln-btn-ghost" data-close>Cancel</button>
        <button class="kiln-btn-publish">Replace in ${nPlaces(count)}</button>`;
      out.after(act);
      act.querySelector('.kiln-btn-publish').onclick = async () => {
        status.textContent = 'Replacing…';
        try {
          const { changed, commit, count: done } = await whileSending(() => replaceEverywhere({ gh: state.gh, repo: cfg.repo, branch, hits, find, repl }));
          const thisPage = changed.find(c => c.path === state.page.path);
          if (thisPage) journalAdd({ type: 'compare', target: location.pathname, expect: djb2(thisPage.text), desc: 'Find & replace', sha: commit.sha });
          // The number said is the number of places really changed, not the number previewed.
          status.textContent = replacedText(done, changed.length, left, !!thisPage) + rest;
          act.remove();
          if (thisPage) await showReplaced().catch(err => console.warn('[kiln] the page could not be read again', err));
        } catch (err) {
          // A page changed since the preview read it: its words here are old, so they are not written. Preview again.
          if (err.changedSince) { status.textContent = changedSinceText(err.changedSince); act.remove(); out.innerHTML = ''; return; }
          status.textContent = stopped(err, 'replaced', typedIn(m)) || notDone('Nothing was replaced.', err);
        }
      };
    } catch (err) { status.textContent = stopped(err, '', typedIn(m)) || notDone('The pages could not be searched.', err); }
  };
}

// ─── Drafts (kiln-drafts branch) ─────────────────────────────────────────────

// Which file on the drafts branch is a draft, and what is said about it: draft-state.js.

async function ensureDraftBranch() {
  try {
    await state.gh.request('GET', `/repos/${cfg.repo}/git/ref/${encodeURIComponent('heads/' + DRAFT_BRANCH)}`);
  } catch {
    const main = await state.gh.request('GET', `/repos/${cfg.repo}/git/ref/${encodeURIComponent('heads/' + (cfg.branch || 'main'))}`);
    await state.gh.request('POST', `/repos/${cfg.repo}/git/refs`, { ref: `refs/heads/${DRAFT_BRANCH}`, sha: main.object.sha });
  }
}

async function saveDraft() {
  if (!state.pending.size) return;
  if (cfg.sandbox) { saveDraftSandbox(); return; }
  // Drafts save only text/attribute edits. Uploaded images and added sections
  // live in pendingBinaries/pendingStructural, which a draft can't carry — a
  // draft referencing an uncommitted image would publish a broken link, and an
  // annotation-dependent edit would be silently dropped. Make the user publish
  // (or discard) those first rather than lose them.
  if (state.pendingBinaries.size || state.pendingStructural.length) {
    setStatus('Publish your new images / added sections first. Drafts save text edits only', 'error');
    return;
  }
  // A page has one draft. One that was not brought back in this tab, somebody else's perhaps, is replaced only when that is meant.
  setStatus('Saving draft…', 'saving');
  try {
    const there = await getFile(state.gh, cfg.repo, state.page.path, DRAFT_BRANCH).catch(() => null);
    let note = null;
    try { note = sessionStorage.getItem(draftResumedKey()); } catch { /* no storage: it is asked */ }
    if (there && djb2(there.text) !== djb2(state.page.text) && noteIsStale(note, there.sha) && there.sha !== state.draftMine) {
      const other = await draftOfPage({ gh: state.gh, repo: cfg.repo, path: state.page.path, branch: cfg.branch || 'main', pageText: state.page.text });
      if (other && !(await askFirst(modal, draftOverDraft(other)))) { setStatus('Nothing was saved. Your changes are still here.', 'saved'); return; }
    }
  } catch (err) { console.warn('[kiln] could not ask whether this page has a draft', err); }
  // Counted as a save until the draft is written or the attempt has failed (sending.js).
  const sent = state.sending.start();
  const inDraft = new Map([...state.pending].map(([key, v]) => [key, JSON.stringify(v)]));   // what goes into it: anything typed from here on still waits
  try {
    await ensureDraftBranch();
    const edits = editsForFile(state.page.text, flattenPending(), listsWaiting());
    const drafted = applyEdits(state.page.text, edits).html;
    let sha;
    try { sha = (await getFile(state.gh, cfg.repo, state.page.path, DRAFT_BRANCH)).sha; } catch { /* new draft */ }
    // The save says which version of the page the draft was made from, so the
    // next visit can tell a draft that is newer than the page from one the
    // page has since overtaken (draft-state.js).
    const put = await putFile(state.gh, cfg.repo, state.page.path, {
      text: drafted, sha, branch: DRAFT_BRANCH,
      message: draftSaveMessage(state.page.path, await blobSha(state.page.text)),
    });
    state.draftMine = put?.content?.sha || null;   // saved here: saving again goes over it without a question
    for (const [key, v] of inDraft) if (JSON.stringify(state.pending.get(key)) === v) state.pending.delete(key);
    if (state.pending.size) savePendingToStorage(); else clearSavedPending();
    forgetResumedDraft();   // saved again: a later publish of something else is not the publish of this draft
    // Retire undo history at the draft boundary too: the edits now live in the
    // draft branch, so ⌘Z would revert the DOM while the draft still carries them
    // (and redo would re-stage an already-saved edit for a second commit).
    forgetEditHistory();
    document.querySelectorAll('.kiln-modified').forEach(el => { if (!state.pending.has(el.getAttribute('data-cms') || el.getAttribute('data-cms-repeat'))) el.classList.remove('kiln-modified'); });
    refreshPublishButton();
    setStatus('Draft saved ✓ Nothing is live. Resume it any time from this page', 'saved');
  } catch (err) {
    console.error('[kiln] draft', err);
    if (err instanceof ListLoss) { setStatus(LIST_NOT_WHOLE_DRAFT(readableName(err.key)), 'error'); return; }
    say(err, 'saved', notDone('The draft was not saved.', err));
  } finally { sent(); }
}

/**
 * "There's a saved draft of this page": the same question on a real site and
 * in the demo. `words` (draftWords): who saved it and when, and, when the page
 * has been published since, that the draft is the older of the two.
 */
function draftDialog(canDelete, words = null) {
  const m = draftDialogBox(canDelete);
  if (words) { m.querySelector('h3').textContent = words.title; m.querySelector('#kiln-dr-about').textContent = words.body; }
  return m;
}
function draftDialogBox(canDelete) {
  return modal(`
    <h3>There's a saved draft of this page</h3>
    <p class="kiln-dim" id="kiln-dr-about">It isn't live. Resume editing it, publish it as-is, or leave it for later.</p>
    <div class="kiln-modal-actions kiln-acts-grid">
      <button class="kiln-btn-ghost" data-close>Later</button>
      ${canDelete ? '<button class="kiln-btn-ghost" id="kiln-dr-del">Delete draft</button>' : ''}
      <button class="kiln-btn-ghost" id="kiln-dr-pub">Publish it now</button>
      <button class="kiln-btn-publish" id="kiln-dr-resume">Resume draft</button>
    </div>
    <p class="kiln-np-step" id="kiln-dr-status"></p>`);
}

/**
 * Try-out mode has no draft branch to save to. The draft is kept in this
 * browser, beside the demo's publishes, and is offered back the next time the
 * page is opened: the same thing a real site does, with nothing sent anywhere.
 */
function saveDraftSandbox() {
  const s = sandboxStore();
  s._createdAt = s._createdAt || Date.now();
  s.drafts = s.drafts || {};
  s.drafts[sandboxPath()] = { ts: Date.now(), edits: Object.fromEntries(state.pending) };
  if (!sandboxSave(s)) { setStatus(SANDBOX_FULL, 'error'); return; }
  state.pending.clear();
  clearSavedPending();
  forgetEditHistory();
  document.querySelectorAll('.kiln-modified').forEach(el => el.classList.remove('kiln-modified'));
  refreshPublishButton();
  setStatus(DEMO_DRAFT_SAVED, 'saved');
}

/** Try-out mode, as the page opens: a draft saved here earlier is offered back. */
function offerDraftSandbox() {
  const draft = sandboxStore().drafts?.[sandboxPath()];
  const n = draft && draft.edits && typeof draft.edits === 'object' ? Object.keys(draft.edits).length : 0;
  if (!n) return;
  const m = draftDialog(true);
  const taken = () => { const s = sandboxStore(); if (s.drafts) { delete s.drafts[sandboxPath()]; sandboxSave(s); } m.remove(); };
  const back = () => restoreSaved({ edits: draft.edits, source: {}, count: n }, Promise.resolve([]), false);
  m.querySelector('#kiln-dr-resume').onclick = async () => {
    taken();
    await back();
    setStatus(`Draft loaded, ${n} change${n === 1 ? '' : 's'}. Publish when ready.`, 'saved');
  };
  m.querySelector('#kiln-dr-pub').onclick = async () => { taken(); await back(); publishSandbox(); };
  m.querySelector('#kiln-dr-del').onclick = async () => {
    if (!(await askFirst(modal, ownDialogCopy('delete-draft', { changes: n, demo: true })))) return;
    taken();
    setStatus('Draft deleted.', 'saved');
  };
}

/**
 * A draft that was resumed is used up by the publish that follows: it comes
 * off the drafts branch, so the page does not offer it again later, when its
 * words are old. Remembered for this tab, so a reload between Resume and
 * Publish does not lose it. A draft saved again since is a newer one and
 * stays. This never stops a publish, and never fails one.
 */
async function retireResumedDraft(publishedKeys = []) {
  let note = null;
  try { note = sessionStorage.getItem(draftResumedKey()); } catch { /* no storage: the draft is offered again, as before */ }
  if (!note || !state.page.path) return;
  const forget = () => forgetResumedDraft();
  let now;
  try { now = await getFile(state.gh, cfg.repo, state.page.path, DRAFT_BRANCH); } catch { forget(); return; }
  if (noteIsStale(note, now?.sha)) { forget(); return; }
  // Something else was published, not what the draft brought back: the draft
  // stays a draft, and is offered again (as the older of the two, if so).
  if (!draftWasPublished(note, now.sha, publishedKeys)) return;
  const sha = now.sha;
  try {
    if (mode === 'admin') {
      await state.gh.request('DELETE', `/repos/${cfg.repo}/contents/${state.page.path.split('/').map(encodeURIComponent).join('/')}`,
        { message: draftPublishedMessage(state.page.path), sha, branch: DRAFT_BRANCH });
    } else if (now.text !== state.page.text) {
      // An invited editor's sign-in cannot delete a file. The page as it was
      // just published is written over the draft, in a commit that says the
      // draft was published: the last change to the file on the drafts branch
      // is then no longer a save of a draft, so it is not offered again.
      // (When the draft and the page are the same text there is nothing to
      // write. That draft is offered once more after the page next changes,
      // as the older of the two, and can be deleted there.)
      await putFile(state.gh, cfg.repo, state.page.path,
        { text: state.page.text, sha, branch: DRAFT_BRANCH, message: draftPublishedMessage(state.page.path) });
    }
    forget();
  } catch (err) { console.warn('[kiln] the published draft could not be taken off the drafts branch', err); }
}

/** The note that a draft was resumed in this tab is thrown away (resumed-draft.js says when). */
function forgetResumedDraft() {
  try { sessionStorage.removeItem(draftResumedKey()); } catch { /* nothing kept */ }
}

async function checkForDraft() {
  if (!state.page.path) return;   // a page built from content files has no file a draft could be of
  let draft;
  try { draft = await getFile(state.gh, cfg.repo, state.page.path, DRAFT_BRANCH); } catch { return; }
  if (!draft || djb2(draft.text) === djb2(state.page.text)) return;
  // A file that differs is not yet a draft: the drafts branch began as a copy
  // of the whole site, and every page published since differs from its copy
  // there. It is a draft when the last change to it on that branch is a save
  // of a draft (one request, made only now that the texts differ). When that
  // cannot be asked, nothing is offered on this visit: old words are never put
  // in front of anyone as a draft on a guess.
  let saved;
  try {
    saved = await draftOfPage({ gh: state.gh, repo: cfg.repo, path: state.page.path, branch: cfg.branch || 'main', pageText: state.page.text });
  } catch (err) { console.warn('[kiln] could not ask whether this page has a draft', err); return; }
  if (!saved) return;
  await restoreAsked;   // one question at a time, and the unpublished edits first
  // Anyone who can save a draft can delete one: the owner by removing the file,
  // an invited editor (whose sign-in cannot remove a file) by writing the page
  // as it is over the draft, in a commit that says the draft was deleted.
  // (Not someone who can only read and comment: that sign-in writes nothing.)
  const canDelete = hasFeature('draft') && !(mode === 'editor' && state.scope?.mode === 'review');
  const m = draftDialog(canDelete, draftWords(saved, { canDelete }));
  const status = m.querySelector('#kiln-dr-status');
  // Bring the draft's parts onto the page as staged edits (each checked first),
  // exactly as typing them would. Both buttons start here.
  const resumeDraft = () => {
    const draftFields = indexHtml(draft.text).fields;
    let applied = 0, refused = 0;
    const brought = [];   // the names of the parts the draft brings back
    for (const [key, f] of draftFields) {
      const liveF = state.fields.fields.get(key);
      // What stands on the part's own tag: a link's address, a picture, its description, a style.
      const own = f.kind === 'repeat' || !liveF?.has ? [] : ['href', 'src', 'alt', 'style'].filter(a => f.has.has(a) && f.has.get(a) !== liveF.has.get(a));
      const at = own.length ? document.querySelector(`[data-cms="${CSS.escape(key)}"]`) : null;
      if (at && !at.closest('[data-cms-repeat]')) {
        const attrs = Object.fromEntries(own.map(a => [a, a === 'href' || a === 'src' ? safeUrl(f.has.get(a)) : a === 'style' ? safeStyle(f.has.get(a)) : f.has.get(a)]));
        beginKey(key, at);
        for (const n of document.querySelectorAll(`[data-cms="${CSS.escape(key)}"]`)) for (const [a, v] of Object.entries(attrs)) {
          if (a === 'style') showStyle(n, v); else { if (a === 'src') { n.removeAttribute('data-kiln-src'); oneFile(n); } n.setAttribute(a, v); }
        }
        at.classList.add('kiln-modified');
        stagePending(key, { attrs });
        applied++; brought.push(key);
      }
      if (!f.inner) continue;
      const value = draft.text.slice(f.inner.start, f.inner.end);
      const liveValue = liveF?.inner ? state.page.text.slice(liveF.inner.start, liveF.inner.end) : null;
      if (value === liveValue) continue;
      const el = document.querySelector(`[data-cms="${CSS.escape(key)}"]`);
      if (!safeToRestore(value, el)) { refused++; continue; }
      if (el && !el.closest('[data-cms-repeat]')) {
        beginKey(key, el);
        writeInside(el, value);
        el.classList.add('kiln-modified');
        stagePending(key, { html: value });
        if (!brought.includes(key)) { applied++; brought.push(key); }
      } else if (liveF?.kind === 'repeat' || el?.hasAttribute('data-cms-repeat')) {
        const cont = document.querySelector(`[data-cms-repeat="${CSS.escape(key)}"]`);
        if (cont) { applyKeyDom(key, value); stagePending(key, { html: value, whole: true }); applied++; brought.push(key); }
      }
    }
    refreshPublishButton();
    // Publishing these is the end of this draft (retireResumedDraft).
    if (applied) { try { sessionStorage.setItem(draftResumedKey(), resumedNote(draft.sha, brought)); } catch { /* it is offered again, as before */ } }
    setStatus(`Draft loaded (${applied} change${applied === 1 ? '' : 's'}). Publish when ready`
      + (refused ? `. ${refused} part${refused === 1 ? ' was' : 's were'} not brought back: ${refused === 1 ? 'it holds' : 'they hold'} code that could run on the page.` : ''), 'saved');
    m.remove();
  };
  m.querySelector('#kiln-dr-resume').onclick = resumeDraft;
  // Not the saved copy of the whole page over the live one: anything published
  // since the draft was saved would be lost. The draft's parts are staged and
  // the publish sheet shows every change before anything goes live.
  m.querySelector('#kiln-dr-pub').onclick = () => { resumeDraft(); requestPublish(); };
  const del = m.querySelector('#kiln-dr-del');
  if (del) del.onclick = async () => {
    // How many parts of the page the draft holds differently from the page as it is.
    let changes = 0;
    for (const [key, f] of indexHtml(draft.text).fields) {
      const live = state.fields.fields.get(key);
      if (f.inner && draft.text.slice(f.inner.start, f.inner.end) !== (live?.inner ? state.page.text.slice(live.inner.start, live.inner.end) : null)) changes++;
    }
    if (!(await askFirst(modal, ownDialogCopy('delete-draft', { changes })))) return;
    status.textContent = 'Deleting…';
    try {
      if (mode === 'admin') {
        await whileSending(() => state.gh.request('DELETE', `/repos/${cfg.repo}/contents/${state.page.path.split('/').map(encodeURIComponent).join('/')}`,
          { message: draftDeleteMessage(state.page.path), sha: draft.sha, branch: DRAFT_BRANCH }));
      } else {
        await whileSending(() => putFile(state.gh, cfg.repo, state.page.path,
          { text: state.page.text, sha: draft.sha, branch: DRAFT_BRANCH, message: draftDeleteMessage(state.page.path) }));
      }
      status.textContent = 'Draft deleted.';
      setTimeout(() => m.remove(), 600);
    } catch (err) {
      status.textContent = stopped(err, 'deleted')
        || (mode !== 'admin' && err.status === 403 ? DRAFT_DELETE_REFUSED : notDone('The draft was not deleted.', err));
    }
  };
}

// ─── Scheduled publishing ────────────────────────────────────────────────────

/**
 * What is scheduled for this site, soonest first, put right for what this tab
 * did a moment ago (scheduled-changes.js mergeScheduled). The menu item's
 * count follows it.
 */
const RECENT_SCHEDULES = () => `kiln_sched_recent:${cfg.repo || ''}`;
/** What this browser scheduled and cancelled in the last two minutes is kept across a reload (scheduled-changes.js keepRecent). */
function rememberRecentSchedules() {
  try { sessionStorage.setItem(RECENT_SCHEDULES(), keepRecent({ made: state.scheduledMade, cancelled: state.scheduledGone })); } catch { /* the menu is then right a minute later */ }
}
function recallRecentSchedules() {
  if (state.scheduledRecalled) return;
  state.scheduledRecalled = true;
  try {
    const kept = readRecent(sessionStorage.getItem(RECENT_SCHEDULES()));
    for (const r of kept.made) if (!state.scheduledMade.some(m => m.id === r.id)) { state.scheduledMade.push(r); state.scheduledMine.add(r.id); }
    for (const [id, t] of kept.cancelled) if (!state.scheduledGone.has(id)) state.scheduledGone.set(id, t);
  } catch { /* nothing kept */ }
}
async function fetchScheduled() {
  recallRecentSchedules();
  const data = await ask(`/schedules?repo=${encodeURIComponent(cfg.repo)}`);
  const rows = mergeScheduled(data.schedules || [], { made: state.scheduledMade, cancelled: state.scheduledGone });
  state.scheduled = rows.length;
  refreshPublishButton();
  return rows;
}

/** The schedule item in the Kiln menu and in the bar: the list alone when the page has nothing to schedule. */
/** Whether edits to content files can be scheduled here: the service applies them to the files at their time. */
const sourceLater = () => sourceEntriesOn || reactFiles();
function openScheduleItem() {
  schedulePanel(undefined, { listOnly: !state.pending.size && !(sourceLater() && state.pendingSource.size) });
}

/** What is scheduled already, in a dialog that has #kiln-sc-list for it: each row with its Cancel. Answers the function that reads it anew. */
function scheduledList(m, status) {
  // A row says what, when and who (scheduled-changes.js). Its Cancel asks one
  // question first, in the row itself, so the dialog and its list stay open.
  function drawRow(row, s) {
    const said = scheduledRow(s, { me: state.user, owner: mode === 'admin', mine: state.scheduledMine.has(s.id), root: cfg.root });
    row.innerHTML = `<span><strong>${escapeHtml(said.what)}</strong>
      <small>${escapeHtml([said.when, said.who].filter(Boolean).join(', '))}</small></span>
      <button class="kiln-btn-ghost">Cancel</button>`;
    row.querySelector('button').onclick = () => {
      status.textContent = '';
      row.innerHTML = `<span>${escapeHtml(cancelQuestion(s, { root: cfg.root }))}</span>
        <button class="kiln-btn-ghost" data-no>${CANCEL_NO}</button>
        <button class="kiln-btn-ghost" data-yes>${CANCEL_YES}</button>`;
      row.querySelector('[data-no]').onclick = () => drawRow(row, s);
      row.querySelector('[data-yes]').onclick = async (e) => {
        e.currentTarget.disabled = true;
        try {
          await whileSending(() => ask('/schedule/cancel', { method: 'POST', body: { repo: cfg.repo, id: s.id } }));
        } catch (err) {
          status.textContent = stopped(err, 'canceled') || notDone('That was not canceled.', err);
          drawRow(row, s);
          return;
        }
        state.scheduledGone.set(s.id, Date.now());
        rememberRecentSchedules();
        // One this tab made: the page still shows its words, which are now neither scheduled nor published.
        // Said in the dialog and on the status line, which may still say when
        // the change was scheduled for and would go on saying it once the dialog is closed.
        const line = cancelledLine({ shownHere: s.kind !== 'source' && state.scheduledMine.has(s.id) });   // a content file's words went back on the page when they were scheduled
        status.textContent = line;
        setStatus(line, 'idle', { hold: 60000 });
        refreshList();
      };
    };
  }
  async function refreshList() {
    const list = m.querySelector('#kiln-sc-list');
    // Try-out mode has nobody to hand a schedule to. It says what a real site
    // does and asks nothing of the worker, which could only answer "forbidden".
    if (cfg.sandbox) { list.innerHTML = `<p class="kiln-dim">${escapeHtml(demoSays('schedule'))}</p>`; return; }
    try {
      const rows = await fetchScheduled();
      if (!m.isConnected) return;
      list.innerHTML = rows.length ? '' : `<p class="kiln-dim">${NOTHING_SCHEDULED}</p>`;
      for (const s of rows) {
        const row = document.createElement('div');
        row.className = 'kiln-inv-row';
        drawRow(row, s);
        list.appendChild(row);
      }
    } catch (err) {
      list.innerHTML = `<p class="kiln-dim">${escapeHtml(stopped(err) || 'The scheduled changes could not be read just now. Try again in a moment.')}</p>`;
    }
  }
  return refreshList;
}

/** `at`: the time that was chosen before (after signing in again), as the time box holds it. */
function schedulePanel(at, opts) {
  // `opts.listOnly`: what is already scheduled, without the part that schedules.
  let listOnly = opts?.listOnly === true;
  // Edits to content files only: the worker's scheduler applies them to the files at that time.
  if (!listOnly && !state.pending.size && state.pendingSource.size && sourceLater()) return scheduleSourcePanel(at);
  if (!state.pending.size) {
    if (!listOnly && !state.scheduled) return;
    listOnly = true;
  }
  // Scheduling re-applies text edits later against the live source; it can't
  // carry queued image uploads or added sections (same reason as drafts).
  let first = '';
  if (!listOnly && (state.pendingBinaries.size || state.pendingStructural.length)) {
    if (!state.scheduled) {
      setStatus('Publish your new images / added sections first. Scheduling covers text edits only', 'error');
      return;
    }
    // Something is scheduled: the list still opens, and says why nothing can be added to it yet.
    listOnly = true;
    first = PUBLISH_FIRST;
  }
  const inOneHour = new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const scheduling = listOnly ? 0 : countChanges(publishItems({ light: true }).filter(i => state.pending.has(i.key)));
  // The list alone: its title, the list, the line under it, and Close.
  const m = listOnly ? modal(`
    <h3>${LIST_TITLE}</h3>${first ? `
    <p class="kiln-dim">${escapeHtml(first)}</p>` : ''}
    <div id="kiln-sc-list" class="kiln-inv-list">Loading…</div>
    <p class="kiln-np-step" id="kiln-sc-status"></p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Close</button>
    </div>`) : modal(`
    <h3>${scheduleTitle(scheduling)}</h3>
    <p class="kiln-dim" data-make>${scheduleHow(scheduling)}</p>
    <label data-make>Publish at <input type="datetime-local" id="kiln-sc-at" value="${typeof at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at) ? at : inOneHour}"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close id="kiln-sc-close">Cancel</button>
      <button class="kiln-btn-publish" id="kiln-sc-go" data-make>Schedule</button>
    </div>
    <h4 data-make>Already scheduled</h4>
    <div id="kiln-sc-list" class="kiln-inv-list">Loading…</div>
    <p class="kiln-np-step" id="kiln-sc-status"></p>`);
  const status = m.querySelector('#kiln-sc-status');
  const refreshList = scheduledList(m, status);
  refreshList();
  if (!listOnly) m.querySelector('#kiln-sc-go').onclick = async () => {
    const at = m.querySelector('#kiln-sc-at').value;
    if (!at) return;
    if (!canWaitUntil(at)) { status.textContent = PICK_A_TIME; return; }
    if (cfg.sandbox) { status.textContent = `${demoShort('schedule')} Your edit${state.pending.size > 1 ? 's are' : ' is'} still here, to publish now.`; return; }
    status.textContent = 'Scheduling…';
    const go = m.querySelector('#kiln-sc-go');
    go.disabled = true;   // one press, one schedule
    try {
      // Send field-level edits (not a full-page snapshot): the worker re-applies
      // them against the live source at fire time, so edits published in the
      // meantime aren't wiped.
      const edits = flattenPending(), sent = stagedNow();
      const data = await whileSending(() => ask('/schedule', { method: 'POST',
        body: { repo: cfg.repo, path: state.page.path, branch: cfg.branch || 'main',
          edits, at: new Date(at).toISOString(),
          message: `Scheduled edit: ${state.page.path} (via Kiln)`,
          desc: `${state.page.path} (${[...state.pending.keys()].slice(0, 3).join(', ')})` } }));
      if (!data.ok) throw said(data.error || 'The site did not take the schedule');
      // The edits now live in the schedule on the worker — retire the stage.
      retireStaged(sent);
      state.scheduledMine.add(data.id);
      state.scheduledMade.push({ id: data.id, at: data.at, path: state.page.path, kind: 'page', by: mode === 'admin' ? 'admin' : state.user, madeAt: Date.now() });
      rememberRecentSchedules();
      // When it will be published, and that only the page here shows the words
      // until then: in the dialog, and on the status line once it is closed.
      const line = scheduledLine(data.at);
      status.textContent = line;
      setStatus(line, 'idle', { hold: 60000 });
      // Nothing is left to schedule: the dialog is the list now, drawn again with the new row.
      for (const el of m.querySelectorAll('[data-make]')) el.remove();
      m.querySelector('h3').textContent = LIST_TITLE;
      m.querySelector('#kiln-sc-close').textContent = 'Close';
      refreshList();
    } catch (err) {
      go.disabled = false;
      status.textContent = stopped(err, 'scheduled', () => {
        const chosen = m.isConnected ? m.querySelector('#kiln-sc-at').value : '';
        return chosen ? { name: TYPED.schedule, text: new Date(chosen).toLocaleString(), keep: { where: 'schedule', at: chosen } } : null;
      }) || notDone('Nothing was scheduled.', err);
    }
  };
}

/** "Schedule for later…" with edits to content files: one schedule per file, applied to it as it is then. */
function scheduleSourcePanel(at) {
  if (state.pendingBinaries.size) {
    setStatus('Publish your new pictures first. Scheduling covers words and values only.', 'error');
    return;
  }
  const inOneHour = new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const n = state.pendingSource.size;
  const m = modal(`
    <h3>Publish ${n === 1 ? 'this edit' : `these ${n} edits`} later</h3>
    <p class="kiln-dim" data-make>${scheduleHow(n)} Anything published before then stays.</p>
    <label data-make>Publish at <input type="datetime-local" id="kiln-ss-at" value="${typeof at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at) ? at : inOneHour}"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close id="kiln-ss-close">Cancel</button>
      <button class="kiln-btn-publish" id="kiln-ss-go" data-make>Schedule</button>
    </div>
    <h4 data-make>Already scheduled</h4>
    <div id="kiln-sc-list" class="kiln-inv-list">Loading…</div>
    <p class="kiln-np-step" id="kiln-ss-said" role="status"></p>`);
  const refreshList = scheduledList(m, m.querySelector('#kiln-ss-said'));
  refreshList();
  m.querySelector('#kiln-ss-go').onclick = async () => {
    const when = m.querySelector('#kiln-ss-at').value;
    const said = m.querySelector('#kiln-ss-said');
    if (!when) return;
    if (!canWaitUntil(when)) { said.textContent = PICK_A_TIME; return; }
    said.textContent = 'Scheduling…';
    const groups = groupSourceEdits(state.pendingSource, { repo: cfg.repo, branch: cfg.branch || 'main', adapter: cfg.adapter || 'astro' });
    const whatFor = (g) => `${entryTitle(g.file)}: ${g.refs.map(r => sourceName(r).split(' · ')[0]).join(', ')}`.slice(0, 200);
    let done = 0;
    for (const g of groups) {
      try {
        const data = await whileSending(() => ask('/schedule', { method: 'POST', body: { repo: cfg.repo, branch: cfg.branch || 'main', at: new Date(when).toISOString(),
          desc: whatFor(g),
          source: { adapter: cfg.adapter || 'astro', file: g.file, edits: g.body.edits } } }));
        for (const ref of g.refs) { state.pendingSource.delete(ref); syncSourceDom(ref); }
        if (data?.id) {
          state.scheduledMine.add(data.id);
          state.scheduledMade.push({ id: data.id, at: data.at, path: g.file, kind: 'source', desc: whatFor(g), by: mode === 'admin' ? 'admin' : state.user, madeAt: Date.now() });
          rememberRecentSchedules();
        }
        markEntry(g.file);
        done++;
      } catch (err) {
        said.textContent = stopped(err, 'scheduled') || notDone(done ? 'Some of them were scheduled; the rest are still here.' : 'Nothing was scheduled.', err);
        refreshPublishButton();
        return;
      }
    }
    refreshPublishButton();
    said.textContent = `Scheduled for ${scheduledWhen(when)}. You can close this.`;
    // Nothing is left to schedule: the dialog is the list now, with the new row in it.
    for (const el of m.querySelectorAll('[data-make]')) el.remove();
    m.querySelector('h3').textContent = LIST_TITLE;
    m.querySelector('#kiln-ss-close').textContent = 'Close';
    refreshList();
  };
}

// ─── Settings (admin) ────────────────────────────────────────────────────────

function settingsPanel() {
  const ui = localStorage.getItem('kiln_ui_mode') || 'fab';
  const touch = isTouch();
  const auth = cfg.auth || {};
  const isAdmin = mode === 'admin';
  const m = modal(`
    <h3>Settings</h3>
    <h4>Your editor (this browser)</h4>
    <div class="kiln-roles">
      <label class="kiln-role"><input type="radio" name="kiln-uimode" value="fab" ${ui === 'fab' ? 'checked' : ''}>
        <span><strong>Floating button</strong><br><small>A round button you can drag; ${touch ? 'tap it for the menu' : 'hover for the menu'}.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-uimode" value="bar" ${ui === 'bar' ? 'checked' : ''}>
        <span><strong>Top bar</strong><br><small>Fixed bar with all actions visible.</small></span></label>
      <label class="kiln-role"><input type="checkbox" id="kiln-set-nopreview" ${previewOff(localStorage) ? 'checked' : ''}>
        <span><strong>Publish without the preview</strong><br><small>Publish goes live at once, without first showing what will change.</small></span></label>
    </div>
    ${wayOffered(wayWho()) ? `<div class="kiln-roles-label">When you publish</div><div class="kiln-roles">${WAYS.map(w => `
      <label class="kiln-role"><input type="radio" name="kiln-way" value="${w.value}" ${way() === w.value ? 'checked' : ''}>
        <span><strong>${escapeHtml(w.name)}</strong><br><small>${escapeHtml(w.line)}</small></span></label>`).join('')}
    </div>` : ''}
    ${isAdmin ? `
    <h4>${ownerWords('This site (applies to everyone, saved to the repository)', state.kept)}</h4>
    <label class="kiln-role"><input type="checkbox" id="kiln-set-google" ${auth.google !== false ? 'checked' : ''}>
      <span><strong>Google sign-in</strong><br><small>Invited editors and members sign in with their Google account at yoursite.com/kiln.</small></span></label>` : ''}
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Close</button>
      <button class="kiln-btn-publish" id="kiln-set-save">Save</button>
    </div>
    <p class="kiln-np-step" id="kiln-set-status"></p>`);
  const status = m.querySelector('#kiln-set-status');
  m.querySelector('#kiln-set-save').onclick = async () => {
    const newUi = m.querySelector('input[name="kiln-uimode"]:checked').value;
    const uiChanged = newUi !== ui;
    setPreviewOff(localStorage, m.querySelector('#kiln-set-nopreview').checked);
    // The way of working takes effect at once: the Publish button and the menu follow it.
    const wayPicked = m.querySelector('input[name="kiln-way"]:checked');
    // Chosen "Several pages together" with edits waiting on other pages: the sheet of them opens once, below.
    let showWaiting = false;
    if (wayPicked && wayOffered(wayWho())) {
      const was = way();
      setWay(localStorage, wayPicked.value);
      refreshPublishButton();
      showWaiting = wayShowsWaiting(was, way(), otherWaiting().length);
    }
    localStorage.setItem('kiln_ui_mode', newUi);
    const google = isAdmin ? m.querySelector('#kiln-set-google').checked : (cfg.auth?.google !== false);
    const siteChanged = isAdmin && google !== (cfg.auth?.google !== false);
    if (!siteChanged) {
      status.textContent = uiChanged ? 'Saved. Reloading to apply your editor layout…' : 'Saved.';
      if (uiChanged) { if (showWaiting) showWaitingLater(tabStorage()); setTimeout(() => location.reload(), 600); }
      // What waits on other pages is shown in place of these settings, with each page's age, before Publish sends it.
      else if (showWaiting) openWaitingSheet();
      return;
    }
    status.textContent = 'Saving the site settings…';
    try {
      let result = null;
      const places = settingsPlaces(cfg.root, !state.page?.path);
      for (const cfgPath of places) {
        try {
          result = await whileSending(() => editFile(state.gh, cfg.repo, cfgPath, cfg.branch || 'main', (text) => {
            const out = withGoogle(text, google);
            if (out === null) throw said('The site’s settings file (kiln-config.js) is written in a way Kiln does not change by itself. For the owner: set auth: { google: ' + google + ' } in it by hand');
            return out;
          }, 'Kiln settings (via Kiln)'));
          break;
        } catch (err) { if (err?.status !== 404 || cfgPath === places[places.length - 1]) throw err; }
      }
      journalAdd({ type: 'compare', target: '/assets/kiln-config.js', expect: djb2(result.text), desc: 'Site settings', sha: result.commit?.sha });
      cfg.auth = { ...(cfg.auth || {}), google };
      status.textContent = 'Saved ✓ Everyone gets it once the site has rebuilt, in about a minute.' + (uiChanged ? ' Reloading…' : '');
      if (uiChanged) { if (showWaiting) showWaitingLater(tabStorage()); setTimeout(() => location.reload(), 1500); }
      else if (showWaiting) openWaitingSheet();
    } catch (err) {
      status.textContent = stopped(err, 'saved') || notDone('The settings were not saved.', err);
      // The way was changed all the same: what waits is shown at the next start, in place of nothing.
      if (showWaiting) showWaitingLater(tabStorage());
    }
  };
}

/** This tab's sessionStorage, or null where the browser refuses it. */
function tabStorage() {
  try { return window.sessionStorage; } catch { return null; }
}

// ─── Make things editable (admin) ────────────────────────────────────────────
// Kiln annotates its own HTML: pick any element on the page and Kiln splices
// the data-cms attributes into the repo file (or strips them off again). The
// live DOM is mapped to the source by counting same-tag elements in tree order,
// with Kiln-injected chrome filtered out, then sanity-checked by text content.

const PICKABLE = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'a', 'li', 'ul', 'ol',
  'img', 'div', 'section', 'article', 'figure', 'figcaption', 'blockquote', 'small', 'strong', 'b',
  'em', 'mark', 'td', 'th', 'tr', 'tbody', 'table', 'time', 'dl', 'dt', 'dd', 'caption', 'address']);

const KILN_CHROME = '#kiln-fab-wrap,#kiln-topbar,#kiln-toolbar,#kiln-modal,#kiln-imgpop,#kiln-previewbar,#kiln-notices,'
  + '#kiln-presence,#kiln-pickbar,#kiln-update-note,#kiln-sandbox-banner,#kiln-scope-note,.kiln-item-ctl,.kiln-ctl-cell,.kiln-repeat-add,'
  + '.kiln-filterbar,.kiln-filterbar-preview,.kiln-evbar,.kiln-img-handle,'
  + '#kiln-cmt-layer,#kiln-cmt-hint,#kiln-cmt-pop,#kiln-cmt-composer,#kiln-blocks-layer,#kiln-frames-layer,'
  + '[data-kiln-notice]';   // the notice on every page is no part of the page: the count of its tags in the file leaves it out too (engine.js)

function isKilnChrome(el) { return !!el.closest(KILN_CHROME); }

/** The DOM index of `el` among same-tag elements, skipping Kiln-injected ones. */
function domNth(el) {
  const all = [...document.getElementsByTagName(el.tagName)].filter(e => !isKilnChrome(e));
  return all.indexOf(el);
}

let pickMode = null;

/**
 * A bar of a pick mode has gone up at the top of the screen, or come down.
 * While one is up, the "newer Kiln editor" notice, which sits in the same
 * place, is put away (showUpdateNotice), so it cannot lie over the bar's buttons.
 */
function pickBarChanged() { document.documentElement.classList.toggle('kiln-picking', !!document.getElementById('kiln-pickbar')); }

/** A click on one of these is the editor's own business: a pick mode leaves it alone. */
const PICK_LEAVES = '#kiln-pickbar, #kiln-modal, #kiln-update-note';

function exitPickMode() {
  if (!pickMode) return;
  document.removeEventListener('mouseover', pickMode.over, true);
  document.removeEventListener('click', pickMode.click, true);
  document.removeEventListener('keydown', pickMode.esc, true);
  document.querySelectorAll('.kiln-pick-hover').forEach(n => n.classList.remove('kiln-pick-hover'));
  pickMode.bar.remove();
  pickBarChanged();
  // Restore the Kiln button/bar that we hid on entry.
  document.getElementById('kiln-fab-wrap')?.style.removeProperty('display');
  document.getElementById('kiln-topbar')?.style.removeProperty('display');
  pickMode = null;
}

/** The element pick-mode would act on for a given event target. */
function pickCandidate(target) {
  if (!(target instanceof Element) || isKilnChrome(target)) return null;
  // Already-annotated ancestor wins — that's what "remove editing" targets.
  const annotated = target.closest('[data-cms], [data-cms-repeat], [data-cms-menu]');
  if (annotated && !isKilnChrome(annotated)) return annotated;
  for (let el = target; el && el !== document.body; el = el.parentElement) {
    if (PICKABLE.has(el.tagName.toLowerCase())) return el;
  }
  return null;
}

/** What this person can add, in one line: a booking page and a form are the owner's (the demo has the first). */
function addsWords() {
  const kinds = ['a gallery', 'events', 'a video', 'a map'];
  if (mode === 'admin' || cfg.sandbox) kinds.push('a booking page');
  if (state.formsOn && mode === 'admin' && !cfg.sandbox) kinds.push('a form');
  return `Add a section: ${kinds.slice(0, -1).join(', ')} or ${kinds.at(-1)}`;
}

/** Add a NEW section to the page: a gallery, events, a video, a map, a booking page or a form (distinct from make-editable,
 *  which annotates EXISTING content). Inserts a starter block, staged for Publish. */
function addSectionFlow() {
  const m = modal(`
    <h3>Add a section</h3>
    <p class="kiln-dim">Pick what to add, then click where on the page it should go.</p>
    <div class="kiln-roles">
      <label class="kiln-role"><input type="radio" name="kiln-add-kind" value="gallery" checked>
        <span><strong>Photo gallery</strong><br><small>Upload photos; visitors get a grid and a full-screen lightbox.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-add-kind" value="events">
        <span><strong>Events list</strong><br><small>Add events with a form; visitors get list + month/week/day calendar.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-add-kind" value="video">
        <span><strong>Video</strong><br><small>From YouTube or Vimeo; visitors play it on the page.</small></span></label>
      <label class="kiln-role"><input type="radio" name="kiln-add-kind" value="map">
        <span><strong>Map</strong><br><small>Shows where you are; visitors can zoom in and get directions.</small></span></label>
      ${mode === 'admin' || cfg.sandbox ? `<label class="kiln-role"><input type="radio" name="kiln-add-kind" value="booking">
        <span><strong>Booking page</strong><br><small>Your Calendly, Cal.com, Acuity or Google Calendar; visitors pick a time on the page.</small></span></label>` : ''}
      ${state.formsOn && mode === 'admin' && !cfg.sandbox ? `<label class="kiln-role"><input type="radio" name="kiln-add-kind" value="form">
        <span><strong>Form</strong><br><small>Visitors fill it in and send it; Kiln emails each entry to you.</small></span></label>` : ''}
    </div>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-add-go">Choose where →</button>
    </div>`);
  m.querySelector('#kiln-add-go').onclick = () => {
    const kind = m.querySelector('input[name="kiln-add-kind"]:checked').value;
    m.remove();
    pickSectionSpot(kind);
  };
}

/** Click-to-place: hover top-level page sections, click to insert after one. */
function pickSectionSpot(kind) {
  const host = document.querySelector('main') || document.body;
  // Candidate anchors: the page's top-level blocks (skip Kiln chrome).
  const anchors = [...host.children].filter(c => !isKilnChrome(c) && c.getBoundingClientRect().height > 20);
  const bar = document.createElement('div');
  bar.id = 'kiln-pickbar';
  bar.innerHTML = `<span>${pickBarWords({ touch: isTouch() })}</span> <button id="kiln-spot-end">Put it at the end</button>
    <button id="kiln-spot-cancel" class="kiln-pick-cancel">Cancel</button>`;
  document.body.appendChild(bar);
  pickBarChanged();
  let hovered = null;
  const mark = (el) => {
    hovered?.classList.remove('kiln-spot-hover');
    hovered = el;
    el?.classList.add('kiln-spot-hover');
  };
  const over = (e) => {
    if (e.target.closest(PICK_LEAVES)) { mark(null); return; }
    mark(anchors.find(a => a.contains(e.target)) || null);
  };
  const done = (anchor) => {
    cleanup();
    insertNewSection(kind, anchor);   // null anchor = end of page
  };
  const click = (e) => {
    if (e.target.closest(PICK_LEAVES)) return;
    e.preventDefault(); e.stopPropagation();
    const a = anchors.find(x => x.contains(e.target));
    if (a) done(a);
  };
  const key = (e) => { if (e.key === 'Escape') { cleanup(); setStatus('Nothing was added.', 'idle'); } };
  function cleanup() {
    mark(null);
    bar.remove();
    pickBarChanged();
    document.removeEventListener('mouseover', over, true);
    document.removeEventListener('click', click, true);
    document.removeEventListener('keydown', key, true);
  }
  bar.querySelector('#kiln-spot-end').onclick = (e) => { e.stopPropagation(); done(null); };
  bar.querySelector('#kiln-spot-cancel').onclick = (e) => { e.stopPropagation(); cleanup(); setStatus('Nothing was added.', 'idle'); };
  document.addEventListener('mouseover', over, true);
  document.addEventListener('click', click, true);
  document.addEventListener('keydown', key, true);
}

function insertNewSection(kind, anchor) {
  if (kind === 'form') return formPanel({ anchor });
  const stamp = Date.now().toString(36);
  const key = `${kind}_${stamp}`;
  const attr = kind === 'gallery' ? 'data-kiln-gallery' : 'data-kiln-events';
  const heading = kind === 'gallery' ? 'Gallery' : 'Events';
  // The section's headings take the type the site's own headings have, read
  // off the nearest one: it used to arrive in whatever the browser gives a
  // heading nobody styled, which on most sites is plain body text.
  const like = [anchor, anchor?.previousElementSibling, document.querySelector('main') || document.body]
    .map(sec => sec && [...sec.querySelectorAll('h2, h1, h3')].find(h => !isKilnChrome(h) && !h.closest('.kiln-added') && h.getClientRects().length)).find(Boolean);
  const look = like ? headingVars(getComputedStyle(like)) : '';
  // Kiln's own plain look for it, unless the site has styles for an event of its own.
  const plain = !siteStyles('kiln-event');
  if (kind === 'video' || kind === 'map' || kind === 'booking') return addFrame(kind, { look, plain }, (html, key) => {
    const box = document.createElement('div'); box.innerHTML = html.trim();
    const node = box.firstElementChild;
    stageSectionInsert({ node, html, key, anchor });
    node.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
  });
  const html = `\n<section class="kiln-added${plain ? ' kiln-plain' : ''}" style="padding:2.5rem 0${look ? ';' + look : ''}"><div style="max-width:1080px;margin:0 auto;padding:0 1.25rem">`
    + `<h2 class="kiln-added-title" data-cms="${key}_title">${heading}</h2><div data-cms-repeat="${key}" ${attr}></div></div></section>\n`;
  const wrap = document.createElement('div'); wrap.innerHTML = html.trim();
  const node = wrap.firstElementChild;
  stageSectionInsert({ node, html, key, anchor });
  node.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
  setupRepeat(node.querySelector('[data-cms-repeat]'), key);
  setStatus(cfg.sandbox
    ? `${kind === 'gallery' ? 'A gallery' : 'An events list'} is added for this visit to the demo. On a real site, Publish keeps it.`
    : addedSectionLine(kind), 'saved');
}

// ─── Forms: "Add a form", and a Kiln form already on the page (forms-panel.js) ─

/** A promise that waits no longer than `ms`: it then fails, and whoever waited says so and carries on. */
function within(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('no answer in time')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/**
 * The site's forms as the service has them (GET /editor/forms): { on, list }, or null when it did not answer within
 * eight seconds or refused. Asked only where the service said forms are on (state.formsOn), and only when the owner
 * presses a form that is already on the page, or opens a page that shows one (sayFormsBehind); a good answer is kept
 * for this page, a failed one is asked again.
 */
async function editorForms() {
  if (state.forms) return state.forms;
  if (!state.formsOn || mode !== 'admin' || cfg.sandbox || !cfg.worker) return null;
  try {
    // Through the one door (ask), so an ended sign-in is handled as everywhere else.
    const j = await within(ask('/editor/forms'), 8000);
    if (j?.on === true) state.forms = { on: true, list: Array.isArray(j.forms) ? j.forms : [] };
  } catch { /* said by whoever asked */ }
  return state.forms || null;
}

/** The staged change that holds a form made or changed in this visit and not yet published, by the id the page shows for it. */
function stagedForm(id) {
  return state.pendingStructural.find(o => o.form && o.formId === id) || null;
}

/** A Kiln form on the page was pressed: its panel, from what the editor holds for it or from the service's list. */
async function openFormPanel(f) {
  const id = f.getAttribute('data-kiln-form') || '';
  if (!stagedForm(id) && !state.forms) {
    setStatus('Opening the form…', 'saving');
    const got = await editorForms();
    if (!got) { setStatus('We could not read this site’s forms just now. Check your connection and press the form again.', 'error'); return; }
    setStatus('', 'idle');
  }
  if (f.isConnected) formPanel({ el: f });
}

// ─── The form a site had before it was copied (old-form.js) ──────────────────

const KILN_FORM = 'form.kiln-form[data-kiln-form]';
/** A form made or changed here that is written where a form already stands in the file, not in a section of its own. */
const inPlace = (op) => op.op === 'replaceForm' || op.op === 'swapForm';
/** The old form a staged swapForm took off the screen, and what stands there now: { was, now }. */
const swapped = new WeakMap();

/**
 * The form `el` as the page's file has it, when it goes nowhere: { el, at, read }, or null (old-form.js says which
 * forms those are). Found by its place among the forms that are not Kiln's, counting those a form of this visit stands
 * for, and by what it asks. One the file does not hold, because a script drew it or another file brings it, is none.
 */
function oldForm(el) {
  const text = /\.html?$/i.test(state.page?.path || '') && state.page.text;
  if (!text || cfg.sandbox || el.matches(KILN_FORM) || isKilnChrome(el) || el.closest('[data-cms], [data-cms-repeat], [data-cms-menu], [data-kiln-source]')) return null;
  const standsFor = (f) => state.pendingStructural.some(o => o.op === 'swapForm' && o.formId === f.getAttribute('data-kiln-form'));
  const forms = [...document.getElementsByTagName('form')].filter(f => !isKilnChrome(f) && (!f.matches(KILN_FORM) || standsFor(f)));
  const controls = [...el.querySelectorAll('input, select, textarea, button')];
  const at = { nth: forms.indexOf(el), sign: formSign(controls.map(n => [n.tagName, n.getAttribute('type'), n.getAttribute('name')])) };
  // A box to write in that has no place on the screen is a trap for robots. One to tick or choose from may be drawn by its label.
  const unseen = new Set(controls.flatMap((n, i) => { const r = n.getBoundingClientRect(); return !n.matches('select, button, [type="checkbox"], [type="radio"]') && (!n.getClientRects().length || r.right + scrollX <= 0 || r.bottom + scrollY <= 0) ? [i] : []; }));
  const read = readOldForm(text, at, { page: location.href, unseen });
  return read && { el, at, read };
}

/**
 * A press on a form of the old site, or a try to send it: the line says that it does not send anywhere, and offers the
 * owner the way to make it work. Answers whether it was one. Its button is held back: sending it would only load the
 * page again, edits and all. Said only where Kiln can help: to the owner where forms are on, and to an invited editor
 * who has something to change on this page.
 */
function sayOldForm(e, target) {
  const el = target.closest('form');
  if (!el || target.closest('[data-cms], [data-kiln-source], a[href]')) return false;
  const owner = mode === 'admin';
  if (owner ? !state.formsOn : !document.querySelector('.kiln-field')) return false;
  const old = oldForm(el);
  if (!old) return false;
  if (e.type === 'submit' || target.closest('button, input[type="submit"], input[type="image"]')) e.preventDefault();
  if (!lineIsFree()) return true;
  if (isTouch()) document.activeElement?.blur?.();   // the keyboard would lie over the line
  setStatus(oldFormLine(owner), 'idle', { hold: 12000, tag: 'not-here', ...(owner ? { action: { label: MAKE_IT_WORK, title: 'Open its questions as a form that sends to you', run: () => makeItWork(old) } } : {}) });
  return true;
}
document.addEventListener('submit', (e) => { if (e.target instanceof Element && document.getElementById('kiln-status')) sayOldForm(e, e.target); }, true);

/** "Make it work": the form panel, with the old form's questions in it. */
function makeItWork(old) {
  if (!old.el.isConnected || state.active) return;
  // Words of the form that were edited here and wait for Publish would have no place to go once the form is another.
  if (old.el.querySelector('.kiln-modified')) { setStatus('You changed words in this form. Publish them first, then press the form again.', 'idle', { hold: 9000 }); return; }
  setStatus('', 'idle');
  formPanel({ old });
}

/** The new form in the old one's place: shown now, and in the page's file at Publish. */
function swapOldForm(old, form, button, mark) {
  const made = (look) => kilnFormHtml({ id: mark, fields: form.fields, button, look }, ''), wasSend = sendButton(old.el), looked = wasSend && measureButton(wasSend), bare = looked && measureBare(wasSend);
  let markup = made('');
  const wrap = document.createElement('div');
  wrap.innerHTML = oldFormSwap(state.page.text, old.at, markup, wordsKept)?.html || '';
  const now = wrap.firstElementChild;
  if (!now || !old.el.isConnected) { setStatus('That form is not in the page’s file any more. Load the page again and press the form once more.', 'error'); return; }
  old.el.replaceWith(now);
  // The new button looks as the old one did (button-look.js): both are measured on this page, and what differs is written on it.
  const send = sendButton(now.querySelector(KILN_FORM)), look = looked && send ? lookStyle(looked, measureButton(send), bare) : '';
  if (look) { send.setAttribute('style', look); markup = made(look); }
  const op = { op: 'swapForm', at: old.at, html: markup, key: `form_${mark}`, name: form.name, form, button, look, formId: mark };
  now.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
  swapped.set(op, { was: old.el, now });
  state.pendingStructural.push(op);
  pushUndoEntry({ steps: [{ formSwap: { was: old.el, now, op, prev: null } }] });
  refreshPublishButton();
  setStatus('The form is ready. Publish to put it on the page.', 'saved');
}

/** "Put the old form back", before the new one was published: the page is as it was, and Undo brings the new one again. */
function putOldFormBack(op) {
  const { was, now } = swapped.get(op), ops = state.pendingStructural;
  now.replaceWith(was);
  ops.splice(ops.indexOf(op), 1);
  pushUndoEntry({ steps: [{ formSwap: { was: now, now: was, op: null, prev: op } }] });
  refreshPublishButton();
  setStatus('The old form is back. The new one was not published.', 'saved');
}

const FORM_THANKS_DEFAULT = 'Thank you. Your message has been sent.';

/** The form panel: a new form (to go after `anchor`, or at the end, or in the place of the `old` form that sends nowhere) or the Kiln form `el` already on the page. */
function formPanel({ anchor = null, el = null, old = null, fresh = false, anyway = false } = {}) {
  const id = el?.getAttribute('data-kiln-form') || '';
  // A form made or changed in this visit waits for Publish in the editor (stagedForm); any other is the service's.
  // `fresh`: the form as the service has it now, whatever waits here ("Show the newer one").
  const waiting = id && !fresh ? stagedForm(id) : null;
  const known = id && !waiting ? (state.forms?.list || []).find(f => f.id === id) : null;
  if (id && !waiting && !known) {
    // A form the service does not have: it cannot be changed, and it can be taken off the page.
    const dead = modal(`
      <h3>This form no longer works</h3>
      <p class="kiln-dim">It is not one of this site’s forms in Kiln: it was removed in the dashboard, or it was made for another site. It cannot be changed here, and visitors cannot send it.</p>
      <div class="kiln-modal-actions">
        <button class="kiln-btn-ghost" data-close>Close</button>
        <button class="kiln-btn-publish" id="kiln-form-take-off">Remove it from the page</button>
      </div>`);
    dead.querySelector('#kiln-form-take-off').onclick = () => { dead.remove(); if (el.isConnected) removeFormFromPage(el, { known: false }); };
    return;
  }
  // A form the service has switched off, on the page all the same: visitors are told it is closed. Said before anything
  // else; `anyway` is that dialog's own "Change the form", so a form paused on purpose can be reworded while it is off.
  if (known?.off && !anyway) { formOffDialog(el, known); return; }
  // This page's copy of the form is older than the service's list: said first, with the way to bring the page up to date.
  if (known && el && !anyway && !fresh && formBehind(el, known)) { formBehindDialog(el, known); return; }
  const from = waiting ? { ...waiting.form, button: waiting.button } : known ? { id, name: known.name, fields: known.fields, thanks: known.thanks, button: buttonTextOf(el) } : old ? { ...old.read, thanks: '' } : null;
  // When the service last changed this form, as the editor read it: sent with a check and a save, so a form changed
  // since in another tab or in the dashboard is said here and not written over.
  let wasAt = (waiting ? waiting.was : known?.updated_at) ?? null;
  let model = from
    ? { id: from.id || '', name: from.name, button: from.button, thanks: from.thanks === FORM_THANKS_DEFAULT ? '' : from.thanks, fields: from.fields.map(f => ({ ...f, options: Array.isArray(f.options) ? f.options.join('\n') : (f.options || '') })) }
    : fromTemplate('contact');
  const m = modal(`
    <h3>${id ? 'Change this form' : old ? 'Make this form work' : 'Add a form'}</h3>
    ${old ? `<p class="kiln-dim">These are the questions of the form on this page. Once you publish, what visitors send is emailed to you. ${escapeHtml(leftOutLine(old.read.left))}</p>` : ''}
    ${id || old ? '' : `<div class="kiln-roles" id="kiln-form-start">${Object.entries(FORM_TEMPLATES).map(([k, t], i) => `<label class="kiln-role"><input type="radio" name="kiln-form-start" value="${k}"${i ? '' : ' checked'}>
      <span><strong>${escapeHtml(t.title)}</strong><br><small>${escapeHtml(t.fields.map(f => f.label).join(', '))}</small></span></label>`).join('')}</div>`}
    <label class="kiln-form-line">Form name <small class="kiln-dim">(shown to you in the dashboard)</small><br><input id="kiln-form-name" type="text" maxlength="100"></label>
    <div id="kiln-form-fields"></div>
    <p><button class="kiln-btn-ghost" id="kiln-form-addfield" type="button">＋ Add a field</button></p>
    <label class="kiln-form-line">Button text<br><input id="kiln-form-button" type="text" maxlength="80"></label>
    <label class="kiln-form-line">Thank-you message <small class="kiln-dim">(shown in place of the form once it is sent)</small><br><textarea id="kiln-form-thanks" rows="2" maxlength="1000" placeholder="${escapeHtml(FORM_THANKS_DEFAULT)}"></textarea></label>
    <p id="kiln-form-problem" class="kiln-form-problem" role="alert" hidden></p>
    <div class="kiln-modal-actions">
      ${id ? '<button class="kiln-btn-ghost" id="kiln-form-remove" type="button" title="We keep the entries it has">Remove the form</button>' : ''}
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-form-save">${id ? 'Save the form' : old ? 'Replace the old form' : 'Add the form'}</button>
    </div>`);
  m.querySelector('.kiln-modal-body').classList.add('kiln-form-panel');
  const q = (s) => m.querySelector(s);
  const rows = q('#kiln-form-fields');
  // What is missing, or the service's refusal: in the panel's own alert line, scrolled into sight (it sits just above Save).
  const say = (words) => {
    const p = q('#kiln-form-problem');
    p.textContent = words;
    p.hidden = !words;
    if (words) { const b = p.closest('.kiln-modal-body'); b.scrollTop = b.scrollHeight; }
  };
  const draw = () => {
    rows.innerHTML = model.fields.map((f, i) => `<fieldset class="kiln-form-row" data-i="${i}">
      <legend class="kiln-dim">Field ${i + 1}</legend>
      <label>Label <input data-k="label" type="text" maxlength="200" value="${escapeHtml(f.label || '')}"></label>
      <label>Type <select data-k="type">${FORM_TYPES.map(([v, w]) => `<option value="${v}"${v === f.type ? ' selected' : ''}>${w}</option>`).join('')}</select></label>
      <label class="kiln-form-req"><input data-k="required" type="checkbox"${f.required ? ' checked' : ''}> Required</label>
      ${f.type === 'select' ? `<label>Choices, one on each line<textarea data-k="options" rows="3">${escapeHtml(f.options || '')}</textarea></label>` : ''}
      <div class="kiln-form-acts"><button class="kiln-btn-ghost" type="button" data-do="up" title="Move this field up" aria-label="Move this field up"${i ? '' : ' disabled'}>↑</button><button class="kiln-btn-ghost" type="button" data-do="down" title="Move this field down" aria-label="Move this field down"${i < model.fields.length - 1 ? '' : ' disabled'}>↓</button><button class="kiln-btn-ghost" type="button" data-do="remove" aria-label="Remove field ${i + 1}">Remove</button></div>
    </fieldset>`).join('');
  };
  const fill = () => { q('#kiln-form-name').value = model.name || ''; q('#kiln-form-button').value = model.button || ''; q('#kiln-form-thanks').value = model.thanks || ''; draw(); };
  const typed = (e) => {
    const r = e.target.closest('.kiln-form-row'), k = e.target.dataset.k;
    if (!r || !k) return;
    const f = model.fields[+r.dataset.i];
    f[k] = k === 'required' ? e.target.checked : e.target.value;
    if (k === 'type' && e.type === 'change') { if (f.type === 'select' && typeof f.options !== 'string') f.options = ''; draw(); }
  };
  rows.addEventListener('input', typed);
  rows.addEventListener('change', typed);
  rows.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-do]');
    if (!b) return;
    e.preventDefault();
    const i = +b.closest('.kiln-form-row').dataset.i, fs = model.fields;
    if (b.dataset.do === 'remove') fs.splice(i, 1);
    else { const j = b.dataset.do === 'up' ? i - 1 : i + 1; if (fs[j]) [fs[i], fs[j]] = [fs[j], fs[i]]; }
    draw();
  });
  q('#kiln-form-start')?.addEventListener('change', (e) => { if (e.target.name === 'kiln-form-start') { model = fromTemplate(e.target.value); fill(); } });
  q('#kiln-form-addfield').onclick = (e) => { e.preventDefault(); model.fields.push({ label: '', type: 'text', required: false }); draw(); rows.querySelector('.kiln-form-row:last-child input[data-k="label"]')?.focus(); };
  fill();
  // "Remove the form": off the page shown at once, staged for Publish, and undone with Undo like any other change.
  // One that stands for the site's old form and is not published yet gives its place back to that form (removeFormFromPage).
  if (waiting?.op === 'swapForm') { q('#kiln-form-remove').textContent = 'Put the old form back'; q('#kiln-form-remove').title = ''; }
  q('#kiln-form-remove')?.addEventListener('click', (e) => { e.preventDefault(); m.remove(); if (el?.isConnected) removeFormFromPage(el, { known: !!known || !!waiting?.form?.id }); });
  const save = q('#kiln-form-save');
  save.onclick = async () => {
    model.name = q('#kiln-form-name').value;
    model.button = q('#kiln-form-button').value;
    model.thanks = q('#kiln-form-thanks').value;
    const problem = formProblem(model);
    if (problem) return say(problem);
    say('');
    save.disabled = true;
    const was = save.textContent;
    save.textContent = 'Checking…';
    const body = formForService(model);
    let j = null, refusal = '';
    try {
      // Checked by the service and not kept there yet (`check`): Kiln keeps the form when the page that carries it is
      // published (settleForms). So a form visitors are sending never changes under a page that still has its old
      // fields, and a form that is started and left is never made. No answer in 15 seconds is said, not waited on.
      j = await formsPost({ form: body, check: true, ...(body.id && wasAt != null ? { was: wasAt } : {}) }, 15000);
    } catch (e) {
      refusal = typeof e?.data?.error === 'string' ? e.data.error : '';
      if (e?.data?.code === 'changed_elsewhere') {
        // Another tab, or the dashboard, changed this form after it was read here. It is said here in the panel, and
        // nothing is written over it unless the owner says so: the next press saves with the time the service named.
        state.forms = null;
        editorForms();   // read again, so the editor knows the form as it is now
        if (e.data.updated_at != null) wasAt = e.data.updated_at;
        save.disabled = false;
        save.textContent = 'Save mine over it';
        // The two ways on are the two buttons: this one, and the form as it is now, in this same panel.
        if (!q('#kiln-form-newer')) {
          save.insertAdjacentHTML('beforebegin', '<button class="kiln-btn-ghost" id="kiln-form-newer" type="button">Show the newer one</button>');
          q('#kiln-form-newer').onclick = async (ev) => {
            ev.preventDefault();
            const got = await editorForms();
            m.remove();
            if (got && el?.isConnected) formPanel({ el, fresh: true });
            else setStatus('We could not read this site’s forms just now. Check your connection and press the form again.', 'error');
          };
        }
        return say(refusal);
      }
    }
    if (!j?.checked || !Array.isArray(j.form?.fields)) {
      save.disabled = false;
      save.textContent = was;
      return say(refusal || 'We could not check the form just now. Check your connection and try again.');
    }
    m.remove();
    stageForm({ el, anchor, old, form: { ...body, fields: j.form.fields }, button: model.button, was: wasAt });
  };
}

/**
 * A form the service has checked: shown on the page as it will be, and staged for Publish with what the service is
 * to keep then (op.form, with the button's words in op.button). A new form has no id until it is kept: the page shows
 * it under a mark of the editor's own (op.formId), which settleForms replaces. `el` is the form on the page being
 * changed, when there is one: a form made earlier in this visit (its staged section is rewritten) or a published one.
 */
function stageForm({ el = null, anchor = null, old = null, form, button, was = null }) {
  formLook();
  const shown = el?.getAttribute('data-kiln-form') || '';
  const had = shown ? stagedForm(shown) : null, look = buttonLookOf(el);
  if (el && form.id) {   // a published form: the one <form> element is replaced in the page's file
    replaceFormOnPage(el, form.id, kilnFormHtml({ id: form.id, fields: form.fields, button, look }, el.getAttribute('action') || ''), { form, button, look, was });
    return;
  }
  const mark = had?.formId || `new${Array.from(crypto.getRandomValues(new Uint8Array(17)), x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('')}`;
  if (old) { swapOldForm(old, form, button, mark); return; }
  const markup = kilnFormHtml({ id: mark, fields: form.fields, button, look }, '');
  const html = had && inPlace(had) ? markup : formSection(markup);
  if (el && had) {   // made in this visit and changed again before Publish: the same staged section, rewritten
    const wrap = document.createElement('div'); wrap.innerHTML = markup;
    const now = wrap.firstElementChild, after = { html, form, button, ...(had.op === 'swapForm' ? { name: form.name } : {}) };
    const before = Object.fromEntries(Object.keys(after).map(k => [k, had[k]]));
    el.replaceWith(now);
    Object.assign(had, after);
    if (swapped.has(had)) swapped.get(had).now = now;
    pushUndoEntry({ steps: [{ formAgain: { was: el, now, op: had, before, after } }] });
    refreshPublishButton();
    setStatus('The form is changed. Publish to put it on the page.', 'saved');
    return;
  }
  const wrap = document.createElement('div'); wrap.innerHTML = html.trim();
  const op = stageSectionInsert({ node: wrap.firstElementChild, html, key: `form_${mark}`, anchor });
  if (op) Object.assign(op, { form, button, formId: mark });
  setStatus('The form is ready. Publish to put it on the page.', 'saved');
}

/** The plain look of a Kiln form (FORM_LOOK_CSS, the form script's own sheet), for a form added to a page that had none: first in the page, under the site's own styles. */
function formLook() {
  if (document.getElementById('kiln-form-css')) return;
  const st = document.createElement('style');
  st.id = 'kiln-form-css';
  st.textContent = FORM_LOOK_CSS;
  document.head.insertBefore(st, document.head.firstChild);
}

/** Said when a form the service kept could not be put back: the service has the change, and the page does not yet. */
const FORM_STILL_KEPT = ' We have kept the form’s change all the same.';

/** One request to the editor's forms route, with a time limit. A refusal is thrown by ask(), the service's own answer in its `data`. */
function formsPost(body, ms) {
  return within(ask('/editor/forms', { method: 'POST', body }), ms);
}

/**
 * Publish, for the forms made or changed in this visit: the service keeps each one now (POST /editor/forms), just
 * before the page that carries it is saved, and a new form's mark gives way to its real id and address in the page's
 * markup. Until here the service had only checked them. The forms it kept are answered (an empty list when none
 * waited); false, and said, when one could not be kept: the page is then not published either, and Publish can be
 * pressed again.
 *
 * The service and the page are kept together like this. When several forms wait they are all checked first, as one
 * lot, and nothing is kept unless all of them can be: the new ones are counted against the site's limit together
 * (`also`). A form changed somewhere else since the editor read it (`was`, the service's updated_at) is refused, said,
 * and not written over. Each form kept here remembers what the service had before (op.kept), so that when one of the
 * others cannot be kept, or the page's own save fails, or the publish is undone, it goes back to what the page
 * carries (unsettleForms) and waits for Publish again.
 */
async function settleForms() {
  const waiting = state.pendingStructural.filter(o => o.form);
  const said = (e) => (typeof e?.data?.error === 'string' ? e.data.error : '');
  const notSaved = (refusal, more = '') => {
    setStatus(`Not published: we could not save the form. ${refusal || 'Check your connection and press Publish again.'}${more}`, 'error');
    return false;
  };
  const elsewhere = (e, more = '') => {
    state.forms = null;
    editorForms();   // read again, so the editor knows the form as it is now
    return notSaved(`${said(e)} Press the form to look at it again.`, more);
  };
  const news = waiting.filter(o => !o.form.id).length;
  if (waiting.length > 1) {
    for (const op of waiting) {
      try { await formsPost({ form: op.form, check: true, ...(!op.form.id ? { also: news - 1 } : op.was != null ? { was: op.was } : {}) }, 15000); }
      catch (e) { return e?.data?.code === 'changed_elsewhere' ? elsewhere(e) : notSaved(said(e)); }
    }
  }
  const done = [];
  for (const op of waiting) {
    const asked = op.form;
    let j = null, refused = null;
    try { j = await formsPost({ form: asked, ...(asked.id && op.was != null ? { was: op.was } : {}) }, 20000); }
    catch (e) { refused = e; }
    const saved = j?.form;
    if (!saved?.id || !Array.isArray(saved.fields)) {
      // The ones kept a moment ago go back, so that no form is left ahead of its page. Said first: it can take a moment.
      if (done.length) setStatus('Not published: putting the other forms back…', 'saving');
      const more = (await unsettleForms(done)) ? FORM_STILL_KEPT : '';
      return refused?.data?.code === 'changed_elsewhere' ? elsewhere(refused, more) : notSaved(said(refused), more);
    }
    const markup = kilnFormHtml({ id: saved.id, fields: saved.fields, button: op.button, look: op.look }, saved.action);
    if (op.op !== 'replaceForm') {   // a new form: its mark gives way to the id the service gave it
      const shown = [...document.querySelectorAll('form.kiln-form[data-kiln-form]')].find(n => n.getAttribute('data-kiln-form') === op.formId);
      if (shown) { const wrap = document.createElement('div'); wrap.innerHTML = markup; shown.replaceWith(wrap.firstElementChild); }
    }
    // What the service had before, in its own words (`replaced`), so that putting it back never depends on a copy the editor may have dropped.
    op.kept = { asked, before: asked.id ? j.replaced || (state.forms?.list || []).find(x => x.id === saved.id) || null : null, at: saved.updated_at ?? null };
    op.html = inPlace(op) ? markup : formSection(markup);
    op.key = `form_${saved.id}`;
    op.formId = saved.id;
    delete op.form;
    if (state.forms) state.forms.list = [...state.forms.list.filter(x => x.id !== saved.id), { id: saved.id, name: saved.name, fields: saved.fields, thanks: saved.thanks, action: saved.action, updated_at: saved.updated_at }];
    done.push(op);
  }
  return done;
}

/**
 * The page was not published after all: each form the Publish kept (`ops`, with op.kept) goes back to what the page
 * carries, and waits for Publish again as it did before. A changed form gets back the name, fields and thank-you it
 * had, by the service's verb for this (`back`): the list that was kept for the page that never came is not
 * remembered there, and when the editor holds no copy of what was before, the service uses its own. A new form, which
 * no page has, is taken away again and does not count toward the site's limit. `published`: the page did go live and
 * its publish is being undone, so the list visitors may still have open is remembered like any other change.
 *
 * All of them are asked at once, so the wait is one request long, not one for each form. One that could not be put
 * back stays kept and no longer waits: the next Publish writes its page, which brings the two together the other way.
 * Answers how many those are, for whoever called to say. Never throws.
 */
async function unsettleForms(ops, { published = false } = {}) {
  let stuck = 0;
  await Promise.all((ops || []).filter(o => o.kept && !o.form).map(async (op) => {
    const { asked, before, at } = op.kept;
    try {
      if (asked.id) {
        const was = at != null ? { was: at } : {};
        const old = before ? { name: before.name, fields: before.fields, thanks: before.thanks } : null;
        const j = await formsPost(published && old ? { form: { id: asked.id, ...old }, ...was } : { back: asked.id, ...was, ...(old ? { form: old } : {}) }, 15000);
        if (!j?.form?.id) throw new Error('not put back');
        op.was = j.form.updated_at ?? null;
        if (state.forms) state.forms.list = [...state.forms.list.filter(x => x.id !== asked.id), { id: j.form.id, name: j.form.name, fields: j.form.fields, thanks: j.form.thanks, redirect: j.form.redirect, off: j.form.off, action: j.form.action, updated_at: j.form.updated_at }];
      } else {
        const j = await formsPost({ unmake: op.formId }, 15000);
        if (!j?.unmade) throw new Error('not taken away');
        if (state.forms) state.forms.list = state.forms.list.filter(x => x.id !== op.formId);
      }
      op.form = asked;
      delete op.kept;
    } catch { stuck++; /* it stays kept and no longer waits */ }
  }));
  return stuck;
}

/**
 * The page is published: the forms it no longer carries (removed in the form panel) stop taking entries, and keep
 * the ones they have. Told only now, so a form is never closed under a page that still shows it, and only for a form
 * the committed file (`text`) really lost: one that is still in it (it was on the page twice) stays open. Never
 * throws: a form that could not be told stays open with no page, which loses nothing, and that is said with a way to
 * try again (formStillOnDialog; in the status line while another dialog is open).
 */
async function formsOff(ops, text) {
  const left = await tellFormsOff((ops || []).filter(o => o.op === 'removeForm' && o.tell && !o.told && !pageHasForm(text, o.id)));
  if (!left.length) return;
  if (!document.getElementById('kiln-modal')) { formStillOnDialog(left); return; }
  setStatus(formStillOnWords(left).title, 'error', { hold: 9000, action: { label: 'Try again', run: () => formStillOnDialog(left) } });
}

/** The service is told of each form that is off its page, all at once. Answers the ones it could not be told of; a form it does not have any more takes no entries. */
async function tellFormsOff(ops) {
  const left = [];
  await Promise.all(ops.map(async (op) => {
    try {
      const j = await formsPost({ off: op.id }, 10000);
      if (!j?.ok) { left.push(op); return; }
      op.told = { wasOff: !!j.was_off };
      state.forms = null;
    } catch (e) { if (e?.status !== 404) left.push(op); }
  }));
  return left;
}

/** The words for removed forms that are still on: one, or several. */
const formStillOnWords = (ops) => (ops.length === 1
  ? { title: 'The form you removed still takes entries', about: 'It is off the page, but we could not switch it off just now. Somebody who has the page open already can still send it.', busy: 'Switching it off…', done: 'The form is switched off', problem: 'We could not switch it off just now. Check your connection and try again.' }
  : { title: 'The forms you removed still take entries', about: 'They are off the page, but we could not switch them off just now. Somebody who has the page open already can still send them.', busy: 'Switching them off…', done: 'The forms are switched off', problem: 'We could not switch them off just now. Check your connection and try again.' });

/** A published page lost a form and the service could not be told: said, with the way to try again. The dialog becomes its own answer, as in formOffDialog. */
function formStillOnDialog(ops) {
  const w = formStillOnWords(ops);
  const d = modal(`
    <h3>${w.title}</h3>
    <p class="kiln-dim">${w.about}</p>
    <p id="kiln-form-problem" class="kiln-form-problem" role="alert" hidden></p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Close</button>
      <button class="kiln-btn-publish" id="kiln-form-off" type="button">Try again</button>
    </div>`);
  const off = d.querySelector('#kiln-form-off'), problem = d.querySelector('#kiln-form-problem');
  let waiting = ops;
  off.onclick = async () => {
    off.disabled = true;
    off.textContent = w.busy;
    problem.hidden = true;
    waiting = await tellFormsOff(waiting);
    if (waiting.length) {
      off.disabled = false;
      off.textContent = 'Try again';
      problem.textContent = w.problem;
      problem.hidden = false;
      return;
    }
    d.querySelector('h3').textContent = w.done;
    d.querySelector('.kiln-dim').remove();
    off.remove();
    const done = d.querySelector('.kiln-modal-actions [data-close]');
    done.textContent = 'Done';
    done.className = 'kiln-btn-publish';
  };
}

/**
 * A publish was undone: the forms it kept go back to what the page carries again (unsettleForms), and a form it took
 * off the page takes entries again. All at once. Answers words for the owner when a form could not be put back or
 * opened again, else ''.
 */
async function formsBack(ops) {
  let note = (await unsettleForms(ops, { published: true })) ? FORM_STILL_KEPT : '';
  await Promise.all((ops || []).filter(o => o.op === 'removeForm' && o.told).map(async (op) => {
    try {
      if (!op.told.wasOff) await formsPost({ on: op.id }, 10000);
      delete op.told;
      state.forms = null;
    } catch { note = `${note} We could not open the form for entries again: press the form to switch it on.`; }
  }));
  return note;
}

/**
 * A form the service has switched off that is on the page all the same: its page was restored from History, or it
 * is on a second page and was removed from the first. Visitors who send it are told it is closed. The dialog says
 * so and offers to take entries again (the service's `on`), or to take the form off this page too.
 */
function formOffDialog(el, known) {
  const d = modal(`
    <h3>This form is switched off</h3>
    <p class="kiln-dim">Visitors who send it are told it is closed, and no entries reach you. It was removed from a page of this site, or switched off in the dashboard.</p>
    <p id="kiln-form-problem" class="kiln-form-problem" role="alert" hidden></p>
    <div class="kiln-modal-actions kiln-acts-grid">
      <button class="kiln-btn-ghost" data-close>Close</button>
      ${el ? '<button class="kiln-btn-ghost" id="kiln-form-take-off" type="button">Remove it from the page</button>' : ''}
      ${el ? '<button class="kiln-btn-ghost" id="kiln-form-change" type="button">Change the form</button>' : ''}
      <button class="kiln-btn-publish" id="kiln-form-on" type="button">Take entries again</button>
    </div>`);
  const off = d.querySelector('#kiln-form-take-off');
  if (off) off.onclick = () => { d.remove(); if (el.isConnected) removeFormFromPage(el, { known: true }); };
  // A form paused on purpose can be reworded while it is off: its panel, as for any other form.
  const change = d.querySelector('#kiln-form-change');
  if (change) change.onclick = () => { d.remove(); if (el.isConnected) formPanel({ el, anyway: true }); };
  const on = d.querySelector('#kiln-form-on');
  on.onclick = async () => {
    on.disabled = true;
    on.textContent = 'Switching it on…';
    try {
      const j = await formsPost({ on: known.id }, 10000);
      if (!j?.ok) throw new Error('not switched on');
      Object.assign(known, { off: false, updated_at: j.updated_at ?? known.updated_at });
      // Said here in the dialog, which becomes its own answer: just after a publish the status line is taken (the Undo offer, then the site going live).
      d.querySelector('h3').textContent = 'This form takes entries again';
      d.querySelector('.kiln-dim')?.remove();
      off?.remove();
      change?.remove();
      on.remove();
      const done = d.querySelector('.kiln-modal-actions [data-close]');
      done.textContent = 'Done';
      done.className = 'kiln-btn-publish';
      setStatus('The form takes entries again.', 'saved');
    } catch (e) {
      on.disabled = false;
      on.textContent = 'Take entries again';
      const p = d.querySelector('#kiln-form-problem');
      p.textContent = (typeof e?.data?.error === 'string' && e.data.error) || 'We could not switch the form on just now. Check your connection and try again.';
      p.hidden = false;
    }
  };
}

/**
 * A page was just published: when its file carries a form the service has switched off (a version restored from
 * History brings one back), that is said at once, with the way to open it again. Nothing is asked where forms are
 * off or the page has no Kiln form. Never throws.
 */
async function sayFormsOff(text, before = null) {
  try {
    if (!state.formsOn || !/data-kiln-form\s*=/.test(String(text || ''))) return false;
    const got = await editorForms();
    // Only a form this publish brought back (`before`: the file as it was). One that was on the page already, switched
    // off on purpose, is not said again after every publish: pressing it says so.
    const id = got ? formsBroughtBack(before, text, got.list)[0] : null;
    if (!id || document.getElementById('kiln-modal')) return false;
    const el = [...document.querySelectorAll('form.kiln-form[data-kiln-form]')].find(n => n.getAttribute('data-kiln-form') === id) || null;
    formOffDialog(el, got.list.find(f => f.id === id));
    return true;
  } catch { return false; /* said when the form is pressed */ }
}

/** Whether the form shown on the page is an older copy than the service's list, with no change of it waiting for Publish. */
function formBehind(el, known) {
  const id = el.getAttribute('data-kiln-form') || '';
  return formIsBehind(el.querySelector('input[name="_kiln_v"]')?.value, known.fields) && !state.pendingStructural.some(o => o.formId === id);
}

/**
 * A page whose copy of a form is older than the service's list: the form was changed on another page, pasted here
 * from an earlier copy, or came back with a version from History. Visitors here fill in the older fields, and once
 * that list is no longer honoured (30 days after it was replaced) an entry without a field the form now requires is
 * refused. The dialog says so and offers to write the form on this page again from the service's list.
 */
function formBehindDialog(el, known) {
  const d = modal(`
    <h3>This page has an older copy of this form</h3>
    <p class="kiln-dim">“${escapeHtml(known.name || 'Form')}” was changed after this page was published, so visitors here still fill in the older fields. From 30 days after the change, what they send can be refused.</p>
    <div class="kiln-modal-actions kiln-acts-grid">
      <button class="kiln-btn-ghost" data-close>Close</button>
      <button class="kiln-btn-ghost" id="kiln-form-change" type="button">Change the form</button>
      <button class="kiln-btn-publish" id="kiln-form-update" type="button">Update the form on this page</button>
    </div>`);
  d.querySelector('#kiln-form-change').onclick = () => { d.remove(); if (el.isConnected) formPanel({ el, anyway: true }); };
  d.querySelector('#kiln-form-update').onclick = () => { d.remove(); if (el.isConnected) updateFormOnPage(el, known); };
}

/** "Update the form on this page": the form written again from the service's list, with the button's own words, staged for Publish and undone with Undo. Nothing is saved at the service: it has this list already. */
function updateFormOnPage(el, known) {
  formLook();
  replaceFormOnPage(el, known.id, kilnFormHtml({ id: known.id, fields: known.fields, button: buttonTextOf(el), look: buttonLookOf(el) }, el.getAttribute('action') || known.action || ''));
  setStatus('The form is up to date. Publish to put it on the page.', 'saved');
}

/**
 * The page is open in the editor, or was just published: when a Kiln form on it carries an older mark than the
 * service's list, that is said once, with the way to bring the page up to date (formBehindDialog). Nothing is asked
 * where forms are off or the page shows no Kiln form with a mark, and nothing opens over another dialog. Never throws.
 */
async function sayFormsBehind() {
  try {
    if (!state.formsOn || mode !== 'admin' || cfg.sandbox) return;
    const shown = () => [...document.querySelectorAll('form.kiln-form[data-kiln-form]')].filter(n => !isKilnChrome(n) && n.querySelector('input[name="_kiln_v"]'));
    if (!shown().length) return;
    const got = await editorForms();
    if (!got || document.getElementById('kiln-modal')) return;
    for (const el of shown()) {
      const known = got.list.find(f => f.id === el.getAttribute('data-kiln-form'));
      if (known && !known.off && formBehind(el, known)) { formBehindDialog(el, known); return; }
    }
  } catch { /* said when the form is pressed */ }
}

/**
 * "Remove the form": the form leaves the page shown at once and its removal waits for Publish, with an undo step. A
 * form made in this visit and not yet published simply stops waiting. A published one is taken out of the page's file
 * at Publish (engine removeKilnForm: with the section "Add a form" wrote around it, when it is the only form there),
 * and the service is told only once that page is published (formsOff). `known`: the service has this form; one it
 * does not have is only taken off the page.
 */
function removeFormFromPage(el, { known = false } = {}) {
  const id = el.getAttribute('data-kiln-form') || '';
  const made = stagedForm(id);
  if (made?.op === 'swapForm') { putOldFormBack(made); return; }   // the page's file still has the old form there
  const sec = el.closest('section.kiln-form-section');
  const node = sec && sec.querySelectorAll('form').length === 1 ? sec : el;
  if (node === el) closeFormOnPage(el);
  const parent = node.parentNode, next = node.nextSibling;
  const place = () => parent.insertBefore(node, next && next.parentNode === parent ? next : null);
  const ops = state.pendingStructural;
  const prev = stagedForm(id) || ops.find(o => o.op === 'replaceForm' && o.id === id) || null;
  const unpublished = !!prev && prev.op !== 'replaceForm';   // made in this visit: no page has it yet
  if (prev) ops.splice(ops.indexOf(prev), 1);
  const op = unpublished ? null : { op: 'removeForm', id, key: `form_${id}`, formId: id, tell: known };
  if (op) ops.push(op);
  node.remove();
  pushUndoEntry({ steps: [{ formGone: { node, place, op, prev } }] });
  refreshPublishButton();
  setStatus(unpublished ? 'The form is removed. It was not published yet, so nothing else changes.'
    : known ? 'The form is removed, and we keep its entries. Publish to take it off the page.'
      : 'The form is removed. Publish to take it off the page.', 'saved');
}

/**
 * A form pasted into the page's file without its </form>: the browser shows everything up to the end of its parent
 * inside it. What follows the part with its send button (its last field when it has none) is put after the form
 * before the form is removed or changed, so the page on screen keeps what its file keeps (engine formEnd, the same rule).
 */
function closeFormOnPage(el) {
  if (!kilnFormNeverClosed(state.page?.text, el.getAttribute('data-kiln-form') || '')) return;
  const all = [...el.querySelectorAll('input,select,textarea,button')];
  const type = (n) => (n.getAttribute('type') || '').toLowerCase();
  let part = all.find(n => (n.tagName === 'BUTTON' ? ['', 'submit'] : n.tagName === 'INPUT' ? ['submit', 'image'] : []).includes(type(n))) || all.at(-1) || null;
  while (part && part.parentNode !== el) part = part.parentNode;
  const rest = [];
  for (let n = part ? part.nextSibling : el.firstChild; n; n = n.nextSibling) rest.push(n);
  const next = el.nextSibling;
  for (const n of rest) el.parentNode.insertBefore(n, next);
}

/**
 * A changed Kiln form: shown at once, and staged for Publish as the one <form> element replaced in the page's file.
 * `more` is what the service is to keep at Publish ({ form, button }). Undo puts back the form as it was shown and
 * the change that was waiting before this one, if there was one.
 */
function replaceFormOnPage(el, id, markup, more = {}) {
  closeFormOnPage(el);
  const wrap = document.createElement('div'); wrap.innerHTML = markup;
  const now = wrap.firstElementChild;
  el.replaceWith(now);
  const ops = state.pendingStructural;
  const prev = ops.find(o => o.op === 'replaceForm' && o.id === id) || null;
  if (prev) ops.splice(ops.indexOf(prev), 1);
  const op = { op: 'replaceForm', id, html: markup, key: `form_${id}`, formId: id, ...more };
  ops.push(op);
  pushUndoEntry({ steps: [{ formSwap: { was: el, now, op, prev } }] });
  refreshPublishButton();
  setStatus('The form is changed. Publish to keep the change and put it on the page.', 'saved');
}

// While the owner edits, a Kiln form on the page opens its panel when pressed, and never sends. Only where the service
// said forms are on (state.formsOn): anywhere else a form on the page is left alone, as it always was.
document.addEventListener('click', (e) => {
  if (mode !== 'admin' || cfg.sandbox || !state.formsOn || document.getElementById('kiln-pickbar')) return;
  const f = e.target?.closest?.('form.kiln-form[data-kiln-form]');
  if (!f || isKilnChrome(f)) return;
  e.preventDefault();
  e.stopPropagation();
  openFormPanel(f);
}, true);
document.addEventListener('submit', (e) => {
  if (mode !== 'admin' || cfg.sandbox || !state.formsOn || !e.target?.matches?.('form.kiln-form[data-kiln-form]')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

/** Whether the site's own stylesheet does anything to an element of this class (a box, a border, a background). */
function siteStyles(cls) {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
  box.innerHTML = `<article></article><article class="${cls}"></article>`;
  document.body.appendChild(box);
  const [a, b] = [...box.children].map(n => getComputedStyle(n));
  const differs = ['paddingTop', 'paddingLeft', 'marginTop', 'borderTopWidth', 'borderLeftWidth', 'backgroundColor', 'display', 'boxShadow', 'borderRadius'].some(k => a[k] !== b[k]);
  box.remove();
  return differs;
}

/**
 * Shared staging for a NEW top-level section — the gallery/events flow and the
 * block library both land here. Places `node` live (after `anchor`, or at the
 * end of <main>), stages the matching insertAfter/appendMain op for Publish
 * (sandbox: preview-only), and records one undo entry. Returns the staged op,
 * or null in the sandbox.
 */
function stageSectionInsert({ node, html, key, anchor, at = null, name = '' }) {
  const host = document.querySelector('main') || document.body;
  // The block picker is async — if the anchor section vanished meanwhile
  // (undo, another tab), fall back to the end of the page.
  if (anchor && !anchor.isConnected) anchor = null;
  const place = () => anchor ? anchor.after(node) : host.appendChild(node);
  // Live preview at the chosen spot; the same position is staged for the source.
  let op = null;
  if (anchor) {
    // `at`: the anchor's place as the page's file has it, and what it reads like there (own-sections.js).
    const { tag, nth, like } = at || { tag: anchor.tagName.toLowerCase(), nth: domNth(anchor) };
    place();
    op = { op: 'insertAfter', tag, nth, html, key, ...(like ? { like } : {}) };
  } else {
    place();
    op = { op: 'appendMain', html, key };
  }
  if (name) op.name = name;
  if (!cfg.sandbox) { state.pendingStructural.push(op); refreshPublishButton(); }
  pushUndoEntry({ steps: [{ structural: { node, op: cfg.sandbox ? null : op, html, place } }] });
  node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return cfg.sandbox ? null : op;
}

/** Videos and maps can be changed by whoever publishes this whole page (grants.js offersSections says why nobody else). */
function mayChangeFrames() {
  if (cfg.sandbox) return true;
  if (drawnByReact(cfg) || !state.page?.path || !state.page.text || isSuggestMode()) return false;
  return mode !== 'editor' || (pageInScope() && !state.scope?.keys?.length && state.scope?.mode !== 'review');
}

/** Boot the block library + section chrome (blocks.js gates itself by feature/scope). */
function bootBlocks() {
  initFrames({ state, cfg, owner: mode === 'admin' || !!cfg.sandbox, modal, setStatus, escapeHtml, isKilnChrome, mayChange: mayChangeFrames, pushUndoEntry, refreshPublishButton,
    pageText: () => (state.page?.text ? applyStructural(state.page.text) : null) });
  initBlocks({ state, cfg, mode, hasFeature, pageInScope, keyInScope, modal, setStatus, escapeHtml, stopped,
    isKilnChrome, decorateField, setupRepeat, pushUndoEntry, refreshPublishButton, stageSectionInsert,
    // The screen space Kiln's fixed controls are using right now: a section
    // divider that scrolls under any of them steps aside.
    heldBoxes: () => ['#kiln-quick', '#kiln-fab', '#kiln-sandbox-banner', '#kiln-topbar', ...(isMobileEditor() ? ['#kiln-toolbar'] : [])].map(sel => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r && r.width && r.height ? { top: r.top, bottom: r.bottom } : null;
    }).filter(Boolean),
    sanitizeBlock: (html) => DOMPurify.sanitize(html, BLOCK_SANITIZE),
    sanitizeOwn: (html) => DOMPurify.sanitize(html, OWN_SANITIZE),
    pageText: () => (state.page?.text ? applyStructural(state.page.text) : null),
    menuHrefs: siteMenuHrefs,
    ghRequest: (method, path, body) => state.gh.request(method, path, body),
    fetchFile: (p) => getFile(state.gh, cfg.repo, p, cfg.branch || 'main') });
}

function makeEditableMode() {
  if (pickMode) return exitPickMode();
  // Hide the Kiln button/menu and top bar so they can't intercept picks and
  // aren't left visible-but-dead behind the pick bar.
  const fab = document.getElementById('kiln-fab-wrap'); if (fab) fab.style.display = 'none';
  const top = document.getElementById('kiln-topbar'); if (top) top.style.display = 'none';
  const bar = document.createElement('div');
  bar.id = 'kiln-pickbar';
  bar.innerHTML = `<span><strong>Make-editable mode.</strong> ${isTouch() ? 'Tap' : 'Click'} anything to make it editable, or
    something already editable to make it plain again.<span class="kiln-keys-only"> <kbd>Esc</kbd> exits.</span></span>
    ${offersWholePageHere() ? `<button id="kiln-pick-all" class="kiln-pick-cancel">${WHOLE_PAGE_BUTTON}</button>` : ''}
    <button id="kiln-pick-exit">Done</button>`;
  document.body.appendChild(bar);
  pickBarChanged();
  const all = bar.querySelector('#kiln-pick-all');
  if (all) all.onclick = () => wholePage(all);
  const over = (e) => {
    document.querySelectorAll('.kiln-pick-hover').forEach(n => n.classList.remove('kiln-pick-hover'));
    const c = pickCandidate(e.target);
    if (c) c.classList.add('kiln-pick-hover');
  };
  const click = (e) => {
    if (e.target.closest(PICK_LEAVES)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = pickCandidate(e.target);
    if (!el) return;
    if (el.hasAttribute('data-cms') || el.hasAttribute('data-cms-repeat') || el.hasAttribute('data-cms-menu')) {
      unmakeDialog(el);
    } else {
      makeDialog(el);
    }
  };
  const esc = (e) => { if (e.key === 'Escape') exitPickMode(); };
  bar.querySelector('#kiln-pick-exit').onclick = exitPickMode;
  document.addEventListener('mouseover', over, true);
  document.addEventListener('click', click, true);
  document.addEventListener('keydown', esc, true);
  pickMode = { bar, over, click, esc };
}

/** Whether the bar offers "Make this whole page editable" here (whole-page.js). */
function offersWholePageHere() {
  return offersWholePage({ canMake: canMakeEditable(), sandbox: !!cfg.sandbox, sourceMode: cfg.mode === 'source',
    sourceFields: !!document.querySelector(`[${SOURCE_ATTR}]`), path: state.page?.path || '',
    sectionLimit: mode === 'editor' && !!state.scope?.keys?.length });
}

/** Anything of this page's that is waiting for Publish. */
function anythingUnpublished() {
  return !!(state.pending.size || state.pendingBinaries.size || state.pendingStructural.length || state.pendingSource.size);
}

/** True once the site serves this page with the marks in `saved`; false when two minutes have gone by. */
async function siteHasMarks(saved) {
  const started = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${location.pathname}?kilncb=${Date.now()}`, { cache: 'no-store' });
      if (res.ok && servesMarks(await res.text(), saved)) return true;
    } catch { /* a blip on the way: ask again */ }
    if (Date.now() - started > 2 * 60 * 1000) return false;
    await new Promise(r => setTimeout(r, 4000));
  }
}

/**
 * "Make this whole page editable": the cautious first pass (src/autotag.js)
 * for the page that is open, saved at once as one change to this one file.
 * The words and every decision are in whole-page.js. The write is the one
 * Publish makes for a page (editFile), so an owner and an invited editor each
 * go the way they already do, and the service checks it as it checks any
 * other. The new marks are not switched on in the page as it stands: the page
 * is loaded again once the site serves it with them.
 */
async function wholePage(btn) {
  if (btn.disabled) return;
  if (anythingUnpublished()) { tell(modal, wholePageCopy('unpublished')); return; }
  const path = state.page.path, branch = cfg.branch || 'main';
  btn.disabled = true;
  btn.textContent = WHOLE_PAGE_READING;
  try {
    const plan = wholePagePass((await getFile(state.gh, cfg.repo, path, branch, true)).text);
    if (plan.state !== 'ready') { tell(modal, wholePageCopy(plan.state)); return; }
    if (!(await askFirst(modal, wholePageCopy('ask', { counts: plan.counts })))) return;
    if (anythingUnpublished()) { tell(modal, wholePageCopy('unpublished')); return; }
    btn.textContent = WHOLE_PAGE_SAVING;
    const result = await whileSending(() => editFile(state.gh, cfg.repo, path, branch, (text) => {
      // Worked out again on the very text that is written: nothing but marks, and as many as were agreed to.
      const write = wholePageWrite(text, plan.counts);
      if (!write.html) throw said(WHOLE_PAGE_WHY[write.why]);
      return write.html;
    }, wholePageMessage(path, plan.counts)));
    exitPickMode();
    setStatus(WHOLE_PAGE_SAVED, 'saving');
    // What the editor holds of the file is the file again (a failure to read it here is mended by the reload).
    await loadPageSource().catch(err => console.warn('[kiln] whole page: the file was not read again', err));
    // Not under someone who has begun something else meanwhile: an edit, a box being typed in, a panel.
    const busy = () => anythingUnpublished() || !!state.active || !!document.getElementById('kiln-modal');
    if (await siteHasMarks(result.text) && !busy()) {
      try { sessionStorage.setItem(WHOLE_PAGE_NOTE, wholePageNote(path, result.text)); } catch { /* private mode: the reload goes ahead without it */ }
      location.reload();
    }
    else setStatus(WHOLE_PAGE_RELOAD, 'saved', { hold: 30000 });
  } catch (err) {
    console.error('[kiln] whole page', err);
    setStatus(stopped(err, 'saved') || notDone(WHOLE_PAGE_NOT_DONE, err), 'error');
  } finally {
    if (btn.isConnected) { btn.disabled = false; btn.textContent = WHOLE_PAGE_BUTTON; }
  }
}

function suggestKey(el) {
  const base = (el.textContent || el.getAttribute('alt') || el.tagName).trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').split('_').slice(0, 3).join('_')
    || el.tagName.toLowerCase();
  let key = base.slice(0, 40), n = 2;
  // A name given a moment ago, that waits for Publish, is taken too.
  while (state.fields.fields.has(key) || elementForKey(key)) key = `${base.slice(0, 38)}_${n++}`;
  return key;
}

/** ≥2 children with the same tag → looks like a list of blocks. */
function looksRepeatable(el) {
  const kids = [...el.children].filter(k => !isKilnChrome(k));
  if (kids.length < 2) return false;
  return kids.every(k => k.tagName === kids[0].tagName);
}

function makeDialog(el) {
  const tag = el.tagName.toLowerCase();
  const isImg = tag === 'img';
  const repeatable = !isImg && looksRepeatable(el);
  // A container can host a gallery/events list even when empty — the "+ Add"
  // button seeds the first item — so offer those on any block-level box, not
  // only ones that already contain a list.
  const isContainer = !isImg && (el.children.length >= 1
    || ['div', 'section', 'ul', 'ol', 'aside', 'article', 'figure', 'main'].includes(tag));
  const snippet = (el.textContent || el.getAttribute('alt') || '').trim().slice(0, 70);
  const inRepeat = !!el.closest('[data-cms-repeat]');
  const key = suggestKey(el);
  const kinds = isImg
    ? [{ v: 'img', t: 'Swappable image', d: 'Click to replace it, resize it, and describe it.' }]
    : [
      { v: 'text', t: 'Editable text', d: 'Click-to-edit with formatting, links, images.' },
      { v: 'plain', t: 'Plain text only', d: 'No formatting allowed. Safest for headings and labels.' },
      ...(repeatable && !inRepeat ? [
        { v: 'repeat', t: 'Repeating blocks', d: 'Editors can add, remove, reorder, and tag the blocks inside.' },
      ] : []),
    ];
  const m = modal(`
    <h3>Make this editable</h3>
    <p class="kiln-dim">&lt;${escapeHtml(tag)}&gt; ${snippet ? '· “' + escapeHtml(snippet) + '…”' : ''}</p>
    <div class="kiln-roles">
      ${kinds.map((k, i) => `<label class="kiln-role"><input type="radio" name="kiln-mk-kind" value="${k.v}" ${i === 0 ? 'checked' : ''}>
        <span><strong>${k.t}</strong><br><small>${k.d}</small></span></label>`).join('')}
    </div>
    <label>Field name <input type="text" id="kiln-mk-key" value="${escapeHtml(key)}" pattern="[a-z0-9_]+"></label>
    <p class="kiln-dim">Lowercase letters, numbers, underscores. This is the label editors see on the toolbar.</p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-mk-go">Make editable</button>
    </div>
    <p class="kiln-np-step" id="kiln-mk-status"></p>`);
  m.querySelector('#kiln-mk-go').onclick = async () => {
    const kind = m.querySelector('input[name="kiln-mk-kind"]:checked').value;
    const k = m.querySelector('#kiln-mk-key').value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    const status = m.querySelector('#kiln-mk-status');
    if (!k) return;
    if (state.fields.fields.has(k)) { status.textContent = `"${k}" is already used on this page. Pick another name.`; return; }
    status.textContent = 'Committing…';
    try {
      await annotateElement(el, kind, k);
      m.remove();
    } catch (err) {
      console.error('[kiln] make-editable', err);
      status.textContent = notDone('That was not made editable.', err);
    }
  };
}

function applyAnnotationToDom(el, kind, key) {
  // Reflect the new annotation in the live DOM so it's usable without a reload.
  if (kind === 'img') {
    el.setAttribute('data-cms', key);
    el.setAttribute('data-cms-attr', 'src');
    decorateField(el, key);
  } else if (kind === 'repeat' || kind === 'gallery' || kind === 'events') {
    el.setAttribute('data-cms-repeat', key);
    if (kind === 'gallery') el.setAttribute('data-kiln-gallery', '');
    if (kind === 'events') el.setAttribute('data-kiln-events', '');
    setupRepeat(el, key);
    el.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
  } else {
    el.setAttribute('data-cms', key);
    if (kind === 'plain') el.setAttribute('data-cms-plain', '');
    decorateField(el, key);
  }
}

async function annotateElement(el, kind, key) {
  const tag = el.tagName.toLowerCase();
  const nth = domNth(el);
  if (nth < 0) throw said('Kiln lost track of that part of the page, so please reload and try again');
  const domText = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  // Demo sandbox: no repo to commit to — just wire it up live for the session.
  if (cfg.sandbox) {
    applyAnnotationToDom(el, kind, key);
    state.fields = indexHtml(document.documentElement.outerHTML);
    setStatus(`“${key}” is now editable ✓ (demo: for this session)`, 'saved');
    return;
  }
  const attrs = kind === 'img' ? ` data-cms="${key}" data-cms-attr="src"`
    : kind === 'repeat' ? ` data-cms-repeat="${key}"`
    : kind === 'gallery' ? ` data-cms-repeat="${key}" data-kiln-gallery`
    : kind === 'events' ? ` data-cms-repeat="${key}" data-kiln-events`
    : kind === 'plain' ? ` data-cms="${key}" data-cms-plain`
    : ` data-cms="${key}"`;
  // Verify we can locate it in the CURRENT source (fail early), then STAGE the
  // annotation — it's applied to the file at Publish, so it's pending like any
  // other edit (nothing auto-commits).
  const node = findNthTag(applyStructural(state.page.text), tag, nth);   // with the sections that wait for Publish in it, as on the screen
  if (!node) throw said('Kiln could not find that part in the page’s file. For the owner: if the site builds this page with JavaScript, annotate the source file by hand');
  if (node.shared) throw said('Kiln cannot mark this part by itself: a tag in the page’s file is never closed, so it belongs to other parts too. For the owner: close that tag in the file first');
  const srcText = node.innerText.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (domText && srcText && domText !== srcText) {
    // Often the site's own JS rewrote the text (dates, counters). The element
    // POSITION still matches, so annotating is safe — but confirm, because the
    // editor will show (and could overwrite) the source version, not the
    // script's output.
    // One dialog of the editor's own (own-dialogs.js), not the browser's box.
    if (!(await askFirst(modal, ownDialogCopy('reads-differently', { onScreen: domText, inFile: srcText })))) {
      throw said('The words in the page’s file are not the words on screen, so nothing was changed');
    }
  }
  state.pendingStructural.push({ op: 'annotate', tag, nth, attrs, key });
  applyAnnotationToDom(el, kind, key);
  refreshPublishButton();
  setStatus(`“${key}” is now editable. Publish to save it to the site`, 'saved');
}

/** Apply all staged structural changes (annotate/unannotate) to raw page HTML. `whole`: refuse, in words, where one has no place there any more. */
function applyStructural(text, ops, whole = false) {
  let t = text;
  const swappedAt = [];   // the places, in the file as it was, of the old forms that have given way so far
  for (const s of (ops || state.pendingStructural)) {
    if (s.form) continue;   // a form the service has not kept yet is never written to the page (settleForms keeps it first)
    if (s.op === 'annotate') t = annotateNthTag(t, s.tag, s.nth, s.attrs) || t;
    else if (s.op === 'frame') {
      const out = changeFrame(t, s);
      if (out !== null) t = out;
      else if (whole) throw said(`The ${s.kind} you changed is not in the page’s file any more, so please load the page again and look at it`);
    }
    else if (s.op === 'remove') { const out = removeAnnotations(t, s.key); if (out !== null) t = out; }
    else if (s.op === 'appendMain') { const out = appendIntoNthTag(t, 'main', 0, s.html) || appendIntoNthTag(t, 'body', 0, s.html); if (out) t = out; }
    else if (s.op === 'removeSection') { const out = removeKilnSection(t, s.key); if (out !== null) t = out; }
    else if (s.op === 'replaceForm') { const out = replaceKilnForm(t, s.id, s.html); if (out !== null) t = out; }
    else if (s.op === 'removeForm') { const out = removeKilnForm(t, s.id); if (out !== null) t = out; }
    else if (s.op === 'swapForm') {
      // Two forms that ask for the same are told apart by their place, which each one replaced before it changes.
      const out = replaceOldForm(t, oldFormAfter(s.at, swappedAt), s.html, wordsKept);
      if (out !== null) { t = out; swappedAt.push(s.at.nth); }
    }
    else if (s.op === 'insertAfter') {
      // Place after the chosen element; if it can't be found in source anymore
      // (page changed underneath us), fall back to the end of <main>.
      const at = s.like ? nthLike(t, s) : s;
      const out = insertAfterNthTag(t, at.tag, at.nth, s.html)
        || appendIntoNthTag(t, 'main', 0, s.html) || appendIntoNthTag(t, 'body', 0, s.html);
      if (out) t = out;
    }
  }
  return t;
}

function unmakeDialog(el) {
  const key = el.getAttribute('data-cms') || el.getAttribute('data-cms-repeat') || el.getAttribute('data-cms-menu');
  const kindLabel = el.hasAttribute('data-cms-repeat') ? 'repeating blocks'
    : el.hasAttribute('data-cms-menu') ? 'managed menu' : 'editable field';
  // Keys repeat inside block lists; only the first (indexed) element maps to source.
  const first = document.querySelector(`[data-cms="${CSS.escape(key)}"], [data-cms-repeat="${CSS.escape(key)}"], [data-cms-menu="${CSS.escape(key)}"]`);
  if (first !== el && el.closest('[data-cms-repeat]') !== el) {
    setStatus('Blocks in a list share their field names. Remove editing on the FIRST block, or on the list itself.', 'error');
    return;
  }
  const m = modal(`
    <h3>Remove editing from “${escapeHtml(key)}”?</h3>
    <p class="kiln-dim">This ${kindLabel} stops being editable in Kiln. The content itself stays
    exactly as it is. Only the editing annotation is removed. You can make it editable again any time.</p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-um-go">Remove editing</button>
    </div>
    <p class="kiln-np-step" id="kiln-um-status"></p>`);
  const stripDom = () => {
    ['data-cms', 'data-cms-attr', 'data-cms-plain', 'data-cms-repeat', 'data-cms-menu', 'data-kiln-gallery', 'data-kiln-events']
      .forEach(a => el.removeAttribute(a));
    el.classList.remove('kiln-field', 'kiln-repeat');
    el.removeAttribute('title');
    unreach(el);
    if (kindLabel === 'repeating blocks') el.querySelectorAll('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add').forEach(n => n.remove());
  };
  // Words changed in it that wait for Publish would be left behind with the marking: they go first.
  const waits = !cfg.sandbox && [...state.pending.keys()].some(k => k === key || (el.hasAttribute('data-cms-repeat') && elementForKey(k)?.closest('[data-cms-repeat]') === el));
  if (waits) {
    m.querySelector('p').textContent = 'You changed this part, and the change is not published yet. Publish it first, then remove the editing.';
    const go = m.querySelector('#kiln-um-go');
    go.textContent = 'Publish it';
    go.onclick = () => { m.remove(); requestPublish(); };
    return;
  }
  m.querySelector('#kiln-um-go').onclick = () => {
    // Demo sandbox: no repo — just strip it from the live DOM for the session.
    if (cfg.sandbox) {
      stripDom();
      state.fields = indexHtml(document.documentElement.outerHTML);
      m.remove();
      setStatus(`“${key}” is no longer editable (demo)`, 'saved');
      return;
    }
    // Stage the removal — applied at Publish, pending like any other edit.
    state.pendingStructural.push({ op: 'remove', key });
    stripDom();
    // Drop any pending field edit for this now-unmanaged key.
    state.pending.delete(key);
    refreshPublishButton();
    m.remove();
    setStatus(`“${key}” will stop being editable. Publish to save`, 'saved');
  };
}

// ─── Done / exit ─────────────────────────────────────────────────────────────

function doneEditing() {
  if (state.pending.size || state.pendingBinaries.size || state.pendingStructural.length || state.pendingSource.size) {
    const nDone = changeCount();   // the number on the Publish button
    const m = modal(`
      <h3>${unpublishedHeading(nDone)}</h3>
      <p class="kiln-dim">Publish them first, or discard and exit?</p>
      <div class="kiln-modal-actions">
        <button class="kiln-btn-ghost" data-close>Keep editing</button>
        <button class="kiln-btn-ghost" id="kiln-discard">Discard &amp; exit</button>
        <button class="kiln-btn-publish" id="kiln-pub-exit">Publish first</button>
      </div>`);
    m.querySelector('#kiln-discard').onclick = () => {
      state.pending.clear(); state.pendingBinaries.clear(); state.pendingStructural = [];
      state.pendingSource.clear();
      clearSavedPending();   // discarded: not to be offered back when editing is resumed
      editHistory.undo.length = 0; editHistory.redo.length = 0;
      exitEditMode();
    };
    m.querySelector('#kiln-pub-exit').onclick = async () => { m.remove(); await publish(); };
    return;
  }
  exitEditMode();
}

function exitEditMode() {
  sessionStorage.setItem(PAUSE_KEY, '1');
  location.reload();
}

// ─── UI chrome ───────────────────────────────────────────────────────────────

/**
 * The Kiln FAB — a draggable floating button that expands into the action
 * menu. Replaces the old fixed top bar so the site itself stays unobstructed.
 * Position is remembered per-browser.
 */
/**
 * Sign out. With edits waiting it asks first, in the editor's own dialog:
 * signing out throws them away, whatever kind they are.
 */
async function signOut() {
  const edits = state.pending.size + state.pendingSource.size + state.pendingStructural.length + state.pendingBinaries.size;
  if (edits && !(await askFirst(modal, ownDialogCopy('sign-out', { edits })))) return;
  clearSavedPending();
  // The service is told this person has left, so they stop counting as online
  // at once and not six minutes later. It is told while the sign-in is still
  // good, no ping follows it, and the sign-out goes ahead whatever the answer
  // and after a second and a half at the latest (online.js).
  leaving = true;
  clearInterval(presenceTimer);
  if (!cfg.sandbox && !signInOver) {
    await tellLeft(() => ask('/presence', { method: 'POST', body: leaveBody({ repo: cfg.repo, path: location.pathname, name: state.user }) }));
  }
  window.Kiln.logout();
}

function renderAdminBar() {
  initPalette({ state, cfg, mode, pageInScope, keyInScope, humanizeKey, listSitePages, modal, setStatus, escapeHtml, stopped,
    openDeleted: offersDeletedPages({ mode, gh: state.gh, sandbox: cfg.sandbox }) ? () => deletedPagesPanel(deletedDeps()) : null,
    openWholeSite: takesWholeSiteBack() ? openWholeSite : null,
    openSiteCheck: takesWholeSiteBack() ? openSiteCheck : null,
    chrome: KILN_CHROME,   // the editor's own parts: never searched as the page's words
    fetchFile: (p) => getFile(state.gh, cfg.repo, p, cfg.branch || 'main'),
    // A site a generator builds: its pages are not the repository's .html
    // files. They are listed from its routes, its links and its sitemap, and
    // each is checked against the built site (site-pages.js).
    generated: () => !cfg.sandbox && (cfg.mode === 'source' || (!state.page?.path && !!document.querySelector(`[${SOURCE_ATTR}]`))),
    builtPages: () => builtPages({
      adapter: cfg.adapter || 'astro',
      here: location.href,
      hrefs: reactOn ? reactLinks.hrefs() : [...document.querySelectorAll('a[href]')].filter(a => !a.closest(KILN_CHROME)).map(a => a.getAttribute('href')),
      names: reactLinks.names(),
      treePaths: async () => (await state.gh.request('GET', `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch || 'main')}?recursive=1`))
        .tree.filter(t => t.type === 'blob').map(t => t.path),
      fetchPage: async (pathname) => {
        const res = await fetch(pathname, { credentials: 'same-origin' });
        const at = new URL(res.url || pathname, location.href);
        const same = at.origin === location.origin;
        return { ok: res.ok && same, type: res.headers.get('content-type') || '', path: at.pathname, text: (res.ok || reactOn) && same ? await res.text() : '' };
      },
    }),
    sourceFieldRows: () => [...(state.sourceFields || [])].map(([ref, f]) => ({ ref, name: sourceName(ref), el: f.els.find(el => el.isConnected && !el.classList.contains('kiln-source-locked')) })).filter(r => r.el) });
  initSuggest({ state, cfg, mode, modal, setStatus, escapeHtml, ask, stopped, flattenPending, retireStaged, stagedNow, whileSending,
    saveDraft, journalAdd, humanizeKey, noteTyped, suggestMode: isSuggestMode,
    note: () => keptNote, noteDone: () => { keptNote = ''; },
    fetchFile: (p) => getFile(state.gh, cfg.repo, p, cfg.branch || 'main'),
    ghRequest: (method, path, body) => state.gh.request(method, path, body) });
  initAssist({ state, cfg, mode, modal, setStatus, escapeHtml, ask, say,
    stagePending, stageContainer, commitEdit, humanizeKey,
    noAi: () => noteAi({ aiConfigured: false }) });
  initNotice({ state, cfg, mode, busy: () => !!(state.active || sourceActive || pickMode), modal, escapeHtml, whileSending, journalAdd, djb2, stopped, typedIn, chrome: KILN_CHROME });
  initTheme({ state, cfg, mode, modal, setStatus, escapeHtml, pageInScope, journalAdd, djb2, stopped, whileSending,
    fetchFile: (p) => getFile(state.gh, cfg.repo, p, cfg.branch || 'main') });
  if ((localStorage.getItem('kiln_ui_mode') || 'fab') === 'bar') { renderTopBar(); return; }
  const fab = document.createElement('div');
  fab.id = 'kiln-fab-wrap';
  fab.innerHTML = `
    <div id="kiln-fab-menu" hidden>
      <div class="kiln-fab-head">
        <span class="kiln-brand">Kiln</span>
        <span class="kiln-user">${escapeHtml(state.user)}${mode === 'editor' && !cfg.sandbox ? ' · editor' : ''}</span>
      </div>
      <button id="kiln-publish" class="kiln-fab-item kiln-fab-primary" disabled>Publish</button>
      <div id="kiln-grp-edits" class="kiln-fab-group" hidden>
        <div class="kiln-fab-label">Your unpublished edits</div>
        <button id="kiln-draft" class="kiln-fab-item">Save as draft</button>
        <button id="kiln-sharepreview" class="kiln-fab-item">Share a preview link</button>
        <button id="kiln-schedule" class="kiln-fab-item">Schedule for later…</button>
        <button id="kiln-waiting" class="kiln-fab-item" style="display:none">Waiting on other pages</button>
        <button id="kiln-discard" class="kiln-fab-item kiln-fab-danger">Discard edits</button>
      </div>
      <div class="kiln-fab-group">
        <div class="kiln-fab-label">This page</div>
        <button id="kiln-newpost" class="kiln-fab-item">＋ New post or page</button>
        <button id="kiln-entries" class="kiln-fab-item"${sourceEntriesOn && state.sourceCollections?.size ? '' : ' hidden'}>Entries &amp; drafts</button>
        <button id="kiln-pagesettings" class="kiln-fab-item">Page settings</button>
        <button id="kiln-history" class="kiln-fab-item">History &amp; restore</button>
        <button id="kiln-comments" class="kiln-fab-item">💬 Comments</button>
        ${canMakeEditable() ? `<button id="kiln-addsection" class="kiln-fab-item" title="${addsWords()}">＋ Add a section</button>` : ''}
      ${canMakeEditable() ? '<button id="kiln-makeblock" class="kiln-fab-item">✨ Make text/images editable</button>' : ''}
      </div>
      <div class="kiln-fab-group">
        <div class="kiln-fab-label">Whole site</div>
        <button id="kiln-palette-btn" class="kiln-fab-item">Search &amp; jump <span class="kiln-pal-kbd">⌘K</span></button>
        <button id="kiln-menu" class="kiln-fab-item">Site menu</button>
        <button id="kiln-theme" class="kiln-fab-item">Theme</button>
        ${offersSiteIcon() ? '<button id="kiln-siteicon" class="kiln-fab-item">Site icon</button>' : ''}
        ${offersNotice({ mode, cfg, page: state.page }) ? '<button id="kiln-sitenotice" class="kiln-fab-item">Notice on every page</button>' : ''}
        <button id="kiln-findreplace" class="kiln-fab-item">Find &amp; replace</button>
        ${mode === 'admin' || cfg.sandbox ? '<button id="kiln-suggestions" class="kiln-fab-item">Suggestions <span id="kiln-sug-badge" hidden></span></button>' : ''}
        <button id="kiln-mysuggestions" class="kiln-fab-item" hidden>${escapeHtml(MY_TITLE)}</button>
        ${mode === 'admin' || cfg.sandbox ? '<button id="kiln-invite" class="kiln-fab-item">People &amp; access</button>' : ''}
        <button id="kiln-settings" class="kiln-fab-item">Settings</button>
        <button id="kiln-help" class="kiln-fab-item" data-href="${escapeHtml(helpLink())}" title="Opens the guide in a new tab">Help <span class="kiln-pal-kbd" aria-hidden="true">↗</span></button>
      </div>
      <div class="kiln-fab-foot">
        <button id="kiln-done" title="Hide Kiln and browse normally (stays signed in. Return via the Resume button or yoursite.com/kiln)">Done editing</button>
        <button id="kiln-signout">Sign out</button>
      </div>
    </div>
    <button id="kiln-fab" title="Kiln: drag me anywhere" aria-label="Kiln editing menu" aria-haspopup="true" aria-expanded="false" aria-controls="kiln-fab-menu">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
      <span id="kiln-fab-badge" hidden></span>
      <span id="kiln-fab-dot" title="${escapeHtml(DOT_TITLE)}" hidden></span>
    </button>
    <div id="kiln-quick">
      <div id="kiln-undo-wrap" hidden>
        <button id="kiln-undo-btn" title="Undo last change (⌘Z)" aria-label="Undo">${UNDO_ICON}<span class="kiln-q-label"> Undo</span></button>
        <button id="kiln-redo-btn" title="Redo (⌘⇧Z)" aria-label="Redo"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px" aria-hidden="true"><path d="M21 7v6h-6"/><path d="M20.5 13a9 9 0 1 1-2.6-8.4L21 7"/></svg><span class="kiln-q-label"> Redo</span></button>
      </div>
      <button id="kiln-publish-quick" type="button" hidden>Publish</button>
    </div>
    <div class="kiln-status" id="kiln-status" role="status" hidden></div>`;
  document.body.appendChild(fab);
  fab.querySelector('#kiln-undo-btn').onclick = (e) => { e.stopPropagation(); undoEdit(); };
  fab.querySelector('#kiln-redo-btn').onclick = (e) => { e.stopPropagation(); redoEdit(); };
  // Publish, in the open: the same function as the menu's first item, shown
  // beside the pencil whenever there is something unpublished.
  fab.querySelector('#kiln-publish-quick').onclick = (e) => { e.stopPropagation(); requestPublish(); };
  // A toast you have read is in the way: tap it to put it away.
  fab.querySelector('#kiln-status').addEventListener('click', (e) => {
    if (!e.target.closest('a, button')) e.currentTarget.hidden = true;
  });

  // Restore position (default: bottom-right).
  // (fab-place.js: a hidden button is never measured, and never over the header.)
  const screenNow = () => ({ w: window.innerWidth, h: window.innerHeight });
  function putFab(spot, save) {
    if (!spot) {
      fab.style.left = fab.style.top = fab.style.right = fab.style.bottom = '';
      try { localStorage.removeItem('kiln_fab_pos'); } catch { /* ignore */ }
      return;
    }
    fab.style.left = spot.x + 'px'; fab.style.top = spot.y + 'px';
    fab.style.right = 'auto'; fab.style.bottom = 'auto';
    if (save) try { localStorage.setItem('kiln_fab_pos', JSON.stringify({ ...spot, ...screenNow() })); } catch { /* ignore */ }
  }
  function clampFab() {
    // In its own corner CSS keeps it on screen; on a phone CSS docks it, and the
    // docked box must not overwrite the spot saved for a wider screen.
    if (!fab.style.left || isMobileEditor()) return;
    const r = fab.getBoundingClientRect();
    if (isHiddenBox(r)) return;
    const spot = fabSpot({ x: r.left, y: r.top }, screenNow());
    if (!spot || spot.x !== Math.round(r.left) || spot.y !== Math.round(r.top)) putFab(spot, true);
  }
  try { putFab(fabSpot(JSON.parse(localStorage.getItem('kiln_fab_pos')), screenNow()), false); } catch { /* default position */ }
  requestAnimationFrame(() => { clampFab(); placeQuickRow(); });
  window.addEventListener('resize', () => { clampFab(); placeQuickRow(); });

  const btn = fab.querySelector('#kiln-fab');
  const menu = fab.querySelector('#kiln-fab-menu');

  // The menu is either following the mouse (opened by hovering the pencil: it
  // closes when the mouse leaves) or PINNED (opened, or kept, by a click, a tap
  // or the keyboard: it stays until a second click on the pencil, Escape, or a
  // click somewhere else). One place flips it, so the pencil's aria-expanded
  // and the page-level "menu is open" class never drift from what is on screen.
  let pinned = false;
  const menuOpen = () => !menu.hidden;
  function setMenu(open, pin = false) {
    if (open) positionMenu(); else menu.hidden = true;
    pinned = open && pin;
    btn.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('kiln-menu-open', open);
  }
  fab._kilnMenu = { open: () => !menu.hidden, close: () => setMenu(false) };
  const menuItems = () => [...menu.querySelectorAll('button')].filter(b => !b.disabled && b.getClientRects().length);
  const focusItem = (i) => { const items = menuItems(); if (items.length) items[(i + items.length) % items.length].focus(); };

  // Drag with a click/drag threshold so taps still open the menu.
  // On phones the FAB is docked by CSS (drag would fight the dock and corrupt
  // the saved desktop position) — a pointer there only ever toggles the menu.
  let drag = null;
  let touchedAt = 0;   // a tap also fires a late, made-up mouseenter: see the hover handler
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') touchedAt = Date.now();
    drag = { x: e.clientX, y: e.clientY, left: fab.offsetLeft, top: fab.offsetTop, moved: false, docked: isMobileEditor() };
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener('pointercancel', () => { drag = null; });
  btn.addEventListener('pointermove', (e) => {
    if (!drag || drag.docked) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
    if (drag.moved) {
      setMenu(false);
      const x = Math.min(Math.max(drag.left + dx, 8), window.innerWidth - 56);
      const y = Math.min(Math.max(drag.top + dy, 8), window.innerHeight - 56);
      fab.style.left = x + 'px'; fab.style.top = y + 'px';
      fab.style.right = 'auto'; fab.style.bottom = 'auto';
    }
  });
  btn.addEventListener('pointerup', () => {
    if (drag && drag.moved) {
      // Dropped in the header band: it goes back to its bottom corner.
      putFab(fabSpot({ x: fab.offsetLeft, y: fab.offsetTop }, screenNow()), true);
      placeQuickRow();
    } else if (!menuOpen()) {
      setMenu(true, true);
    } else if (!pinned) {
      // Hovering opened it and this is the click that naturally follows: the
      // person wants the menu. Keep it.
      pinned = true;
    } else {
      setMenu(false);
    }
    drag = null;
  });
  // Enter / Space on the pencil arrive as a click with no pointer behind it
  // (pointer clicks were handled above and are skipped here).
  btn.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    if (menuOpen()) setMenu(false);
    else { setMenu(true, true); focusItem(0); }
  });
  // Arrow keys walk the menu; from the pencil they open it. Escape closes it
  // and hands focus back to the pencil.
  fab.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!menuOpen()) return;
      e.stopPropagation();
      setMenu(false);
      btn.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const onPencil = document.activeElement === btn;
    if (!onPencil && !menu.contains(document.activeElement)) return;
    e.preventDefault();
    if (!menuOpen()) setMenu(true, true);
    const items = menuItems();
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Home') focusItem(0);
    else if (e.key === 'End') focusItem(-1);
    else if (e.key === 'ArrowDown') focusItem(at + 1);          // from the pencil: the first item
    else focusItem(at === -1 ? -1 : at - 1);                    // from the pencil: the last item
  });
  // Escape closes the menu from anywhere on the page too.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menuOpen() || fab.contains(e.target)) return;
    setMenu(false);
  });

  function positionMenu() {
    // Phone: the stylesheet's bottom-sheet rules own the geometry — wipe any
    // inline coordinates a desktop open may have left, then just show it.
    if (isMobileEditor()) { menu.style.cssText = ''; menu.hidden = false; return; }
    // Fixed coordinates, measured then clamped — works wherever the FAB is parked.
    menu.style.position = 'fixed';
    menu.style.visibility = 'hidden';
    menu.hidden = false;
    const br = btn.getBoundingClientRect();
    // As tall as the room on its side of the pencil, and no taller: a full
    // menu on a small laptop scrolls inside itself instead of running off the
    // screen or lying over the pencil and the status line beside it.
    const above = br.top > window.innerHeight / 2;
    menu.style.maxHeight = `${Math.max(220, (above ? br.top : window.innerHeight - br.bottom) - 18)}px`;
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = br.right - mw;                       // right-align to the button…
    left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));   // …then clamp
    let top = above ? br.top - mh - 10 : br.bottom + 10;
    top = Math.max(8, Math.min(top, window.innerHeight - mh - 8));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.visibility = 'visible';
  }

  document.addEventListener('click', (e) => {
    if (!fab.contains(e.target) && menuOpen()) setMenu(false);
  });

  // Hovering the PENCIL opens the menu; leaving the pencil-and-menu area closes
  // it again, unless a click pinned it. Only the pencil opens it: the Undo,
  // Redo and Publish buttons share this wrapper, and reaching for Publish must
  // not throw a menu over it. Not on phones, and not for the mouseenter a
  // browser invents after a tap (it would re-open what the tap just closed).
  let hoverTimer = null;
  btn.addEventListener('mouseenter', () => {
    if (isMobileEditor() || Date.now() - touchedAt < 1000) return;
    clearTimeout(hoverTimer);
    if (!menuOpen()) setMenu(true, false);
  });
  const leaveSoon = (ms) => () => {
    clearTimeout(hoverTimer);
    if (!pinned) hoverTimer = setTimeout(() => { if (!pinned) setMenu(false); }, ms);
  };
  fab.addEventListener('mouseenter', () => clearTimeout(hoverTimer));
  menu.addEventListener('mouseenter', () => clearTimeout(hoverTimer));
  menu.addEventListener('mouseleave', leaveSoon(250));
  fab.addEventListener('mouseleave', leaveSoon(350));

  // An open menu sheet closes when a field's toolbar comes up: a tap on a field
  // under the sheet never reaches the click-away above, because the field's own
  // handler stops it.
  watchToolbar(() => { if (menuOpen()) setMenu(false); });

  const close = (fn) => () => { setMenu(false); fn(); };
  fab.querySelector('#kiln-publish').onclick = close(requestPublish);
  fab.querySelector('#kiln-newpost').onclick = close(newHere);
  fab.querySelector('#kiln-menu').onclick = close(menuEditor);
  fab.querySelector('#kiln-theme').onclick = close(openThemePanel);
  if (offersSiteIcon()) fab.querySelector('#kiln-siteicon').onclick = close(siteIconPanel);
  const noticeBtn = fab.querySelector('#kiln-sitenotice');
  if (noticeBtn) noticeBtn.onclick = close(openNoticePanel);
  fab.querySelector('#kiln-history').onclick = close(historyHere);
  fab.querySelector('#kiln-done').onclick = close(doneEditing);
  fab.querySelector('#kiln-discard').onclick = close(discardEdits);
  fab.querySelector('#kiln-waiting').onclick = close(openWaitingSheet);
  fab.querySelector('#kiln-pagesettings').onclick = close(settingsHere);
  const entriesBtn = fab.querySelector('#kiln-entries');
  if (entriesBtn) entriesBtn.onclick = close(() => entriesPanel(state.pageEntry?.collection));
  fab.querySelector('#kiln-findreplace').onclick = close(findReplacePanel);
  fab.querySelector('#kiln-palette-btn').onclick = close(openPalette);
  fab.querySelector('#kiln-schedule').onclick = close(openScheduleItem);
  fab.querySelector('#kiln-draft').onclick = close(saveDraft);
  fab.querySelector('#kiln-sharepreview').onclick = close(sharePreviewPanel);
  const sugBtn = fab.querySelector('#kiln-suggestions');
  if (sugBtn) sugBtn.onclick = close(suggestionsPanel);
  fab.querySelector('#kiln-mysuggestions').onclick = close(mySuggestionsPanel);
  fab.querySelector('#kiln-comments').onclick = close(openComments);
  const settingsBtn = fab.querySelector('#kiln-settings');
  if (settingsBtn) settingsBtn.onclick = close(settingsPanel);
  fab.querySelector('#kiln-help').onclick = close(openHelp);
  fab.querySelector('#kiln-signout').onclick = close(signOut);
  const inviteBtn = fab.querySelector('#kiln-invite');
  if (inviteBtn) inviteBtn.onclick = close(invitePanel);
  const makeBtn = fab.querySelector('#kiln-makeblock');
  if (makeBtn) makeBtn.onclick = close(makeEditableMode);
  if (drawnByReact(cfg)) appMenu(fab, close);
  const addSecBtn = fab.querySelector('#kiln-addsection');
  if (addSecBtn) addSecBtn.onclick = close(addSectionFlow);

  applyFeatureGating();
  refreshPublishButton();   // suggest-mode label ("Suggest changes") from the first paint
  startSuggestSigns();      // a waiting suggestion (an owner) or a decided one (its suggester): the dot and one sentence
  updateOnlineChip();
  // What this person can do here, in one true sentence (grants.js startLine).
  // A phone has no click, and its outlines are always on.
  const seat = mode === 'editor' && !cfg.sandbox ? state.scope?.mode || null : null;
  // Someone given only some pages, or only some parts, is told which (your-pages.js).
  const limits = limitsHere();
  setStatus(startLine({ user: state.user, touch: window.matchMedia('(hover: none)').matches, scopeMode: seat,
    comments: hasFeature('comments'), pageFile: !!state.page?.path || !!cfg.sandbox, limits }), 'idle', seat === 'review' || (seat === 'suggest' && !state.page?.path) || limits ? { hold: 12000 } : undefined);
}

/**
 * The Undo / Redo / Publish row sits above the pencil, right-aligned to it —
 * which runs off the screen once the pencil has been dragged to the left or the
 * top edge. Flip the row to the side that has room. (Phones dock the pencil
 * bottom-right, so nothing ever flips there.)
 */
function placeQuickRow() {
  const fab = document.getElementById('kiln-fab-wrap');
  const row = document.getElementById('kiln-quick');
  if (!fab || !row) return;
  window.dispatchEvent(new Event('kiln:chrome'));   // the row grew, shrank or emptied: section dividers re-check
  fab.classList.remove('kiln-flip-x', 'kiln-flip-y');
  // Whether anything is in the row, read from what it holds (while a field's
  // toolbar is up the row is not drawn, so its size says nothing): the demo's
  // pill on a phone steps up above a row with something in it.
  document.documentElement.classList.toggle('kiln-row-on', [...row.children].some(c => !c.hidden));
  const r = row.getBoundingClientRect();
  if (!r.width) return;   // nothing in it right now
  if (r.left < 8) fab.classList.add('kiln-flip-x');
  if (r.top < 8) fab.classList.add('kiln-flip-y');
}

/**
 * While a field's toolbar is up (phones dock it across the bottom of the
 * screen), the rest of Kiln's chrome gets out of its way. The stylesheet keys
 * off one class on <html>; this keeps that class true to the DOM, whichever of
 * the several code paths added or removed the toolbar.
 */
function watchToolbar(onOpen) {
  new MutationObserver(() => {
    const open = !!document.getElementById('kiln-toolbar');
    if (open === document.documentElement.classList.contains('kiln-tb-open')) return;
    document.documentElement.classList.toggle('kiln-tb-open', open);
    if (open && onOpen) onOpen();
    guideSync();   // the demo guide's next step may have been waiting behind the toolbar
  }).observe(document.body, { childList: true });
}

function renderTopBar() {
  const bar = document.createElement('div');
  bar.id = 'kiln-topbar';
  bar.innerHTML = `
    <span class="kiln-brand">Kiln</span>
    <span class="kiln-user">${escapeHtml(state.user)}${mode === 'editor' && !cfg.sandbox ? ' · editor' : ''}</span>
    <span class="kiln-status" id="kiln-status" hidden></span>
    <span class="kiln-bar-spacer"></span>
    <span id="kiln-undo-wrap" hidden>
      <button id="kiln-undo-btn" class="kiln-btn-ghost" title="Undo last change (⌘Z)" aria-label="Undo">${UNDO_ICON}</button>
      <button id="kiln-redo-btn" class="kiln-btn-ghost" title="Redo (⌘⇧Z)" aria-label="Redo"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px"><path d="M21 7v6h-6"/><path d="M20.5 13a9 9 0 1 1-2.6-8.4L21 7"/></svg></button>
    </span>
    <button id="kiln-palette-btn" class="kiln-btn-ghost" title="Search &amp; jump (⌘K)">Search</button>
    <button id="kiln-newpost" class="kiln-btn-ghost">+ New</button>${sourceEntriesOn && state.sourceCollections?.size ? '\n    <button id="kiln-entries" class="kiln-btn-ghost" title="Entries and drafts">Entries</button>' : ''}
    <button id="kiln-menu" class="kiln-btn-ghost">Menu</button>
    <button id="kiln-theme" class="kiln-btn-ghost">Theme</button>${offersSiteIcon() ? '\n    <button id="kiln-siteicon" class="kiln-btn-ghost" title="Site icon">Icon</button>' : ''}${offersNotice({ mode, cfg, page: state.page }) ? '\n    <button id="kiln-sitenotice" class="kiln-btn-ghost" title="Notice on every page">Notice</button>' : ''}
    <button id="kiln-pagesettings" class="kiln-btn-ghost">Page</button>
    <button id="kiln-findreplace" class="kiln-btn-ghost">Replace</button>
    <button id="kiln-history" class="kiln-btn-ghost">History</button>
    <button id="kiln-comments" class="kiln-btn-ghost">💬 Comments</button>
    ${canMakeEditable() ? `<button id="kiln-addsection" class="kiln-btn-ghost" title="${addsWords()}">＋ Add</button>` + '<button id="kiln-makeblock" class="kiln-btn-ghost" title="Make text/images editable">✨ Editable</button>' : ''}${mode === 'admin' || cfg.sandbox ? '<button id="kiln-suggestions" class="kiln-btn-ghost" title="Review suggested changes">Suggestions <span id="kiln-sug-badge" hidden></span></button>' : ''}<button id="kiln-mysuggestions" class="kiln-btn-ghost" hidden>${escapeHtml(MY_TITLE)}</button>${mode === 'admin' || cfg.sandbox ? '<button id="kiln-invite" class="kiln-btn-ghost">People</button>' : ''}
    <button id="kiln-settings" class="kiln-btn-ghost">Settings</button>
    <button id="kiln-help" class="kiln-btn-ghost" data-href="${escapeHtml(helpLink())}" title="Opens the guide in a new tab">Help</button>
    <button id="kiln-draft" class="kiln-btn-ghost" hidden>Draft</button>
    <button id="kiln-sharepreview" class="kiln-btn-ghost" hidden title="Save a draft, get a shareable link">Preview link</button>
    <button id="kiln-schedule" class="kiln-btn-ghost" hidden>Schedule</button>
    <button id="kiln-discard" class="kiln-btn-ghost" hidden>Discard</button>
    <button id="kiln-waiting" class="kiln-btn-ghost" style="display:none">Waiting on other pages</button>
    <button id="kiln-publish" class="kiln-btn-publish" disabled>Publish</button>
    <button id="kiln-done" class="kiln-btn-ghost">Done</button>
    <button id="kiln-signout" class="kiln-btn-link">sign out</button>`;
  // Making room for the bar moves the page down by the bar's height, and a
  // browser that keeps what you were reading in place then scrolls by the
  // same amount: the first lines of the page end up under the bar. A page
  // that was at its top stays at its top.
  const atTop = window.scrollY < 2;
  document.body.prepend(bar);
  if (atTop) {
    const up = () => { if (window.scrollY <= bar.offsetHeight + 2) window.scrollTo(0, 0); };
    up(); requestAnimationFrame(up); setTimeout(up, 250);
  }
  bar.querySelector('#kiln-undo-btn').onclick = undoEdit;
  bar.querySelector('#kiln-redo-btn').onclick = redoEdit;
  bar.querySelector('#kiln-publish').onclick = requestPublish;
  bar.querySelector('#kiln-newpost').onclick = newHere;
  const entriesBtn = bar.querySelector('#kiln-entries');
  if (entriesBtn) entriesBtn.onclick = () => entriesPanel(state.pageEntry?.collection);
  const iconBtn = bar.querySelector('#kiln-siteicon');
  if (iconBtn) iconBtn.onclick = siteIconPanel;
  bar.querySelector('#kiln-menu').onclick = menuEditor;
  bar.querySelector('#kiln-theme').onclick = openThemePanel;
  const noticeBtn = bar.querySelector('#kiln-sitenotice');
  if (noticeBtn) noticeBtn.onclick = openNoticePanel;
  bar.querySelector('#kiln-pagesettings').onclick = settingsHere;
  bar.querySelector('#kiln-findreplace').onclick = findReplacePanel;
  bar.querySelector('#kiln-palette-btn').onclick = openPalette;
  bar.querySelector('#kiln-history').onclick = historyHere;
  bar.querySelector('#kiln-comments').onclick = openComments;
  if (drawnByReact(cfg)) appMenu(bar, (fn) => fn);
  bar.querySelector('#kiln-done').onclick = doneEditing;
  bar.querySelector('#kiln-discard').onclick = discardEdits;
  bar.querySelector('#kiln-waiting').onclick = () => openWaitingSheet();
  bar.querySelector('#kiln-draft').onclick = saveDraft;
  bar.querySelector('#kiln-sharepreview').onclick = sharePreviewPanel;
  bar.querySelector('#kiln-schedule').onclick = openScheduleItem;
  bar.querySelector('#kiln-mysuggestions').onclick = mySuggestionsPanel;
  const sugBtn = bar.querySelector('#kiln-suggestions');
  if (sugBtn) sugBtn.onclick = suggestionsPanel;
  bar.querySelector('#kiln-signout').onclick = signOut;
  const inviteBtn = bar.querySelector('#kiln-invite');
  if (inviteBtn) inviteBtn.onclick = invitePanel;
  const makeBtn = bar.querySelector('#kiln-makeblock');
  if (makeBtn) makeBtn.onclick = makeEditableMode;
  const addSecBtn = bar.querySelector('#kiln-addsection');
  if (addSecBtn) addSecBtn.onclick = addSectionFlow;
  bar.querySelector('#kiln-help').onclick = openHelp;
  const settingsBtn = bar.querySelector('#kiln-settings');
  if (settingsBtn) settingsBtn.onclick = settingsPanel;
  applyFeatureGating();
  refreshPublishButton();   // suggest-mode label ("Suggest changes") from the first paint
  startSuggestSigns();      // a waiting suggestion (an owner) or a decided one (its suggester): the dot and one sentence
  updateOnlineChip();
  watchToolbar();
  setStatus(restLine(state.user, null, { limits: limitsHere() }), 'idle');
}

function discardEdits() {
  // The number the Discard button itself shows, counted the same way (edit-count.js).
  const nAll = changeCount();
  if (!nAll && !state.pendingBinaries.size && !state.pendingStructural.length && !state.restoring) return;
  const m = modal(`
    <h3>${discardQuestion(nAll)}</h3>
    <p class="kiln-dim">The page goes back to what's currently live. This can't be undone.</p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Keep editing</button>
      <button class="kiln-btn-publish" id="kiln-disc-go">Discard</button>
    </div>`);
  m.querySelector('#kiln-disc-go').onclick = () => {
    state.pending.clear();
    state.pendingBinaries.clear();   // queued uploads were never committed — just drop them
    state.pendingStructural = [];
    state.pendingSource.clear();
    clearSavedPending();
    location.reload();
  };
}

/**
 * Place the toolbar where it does NOT cover the element being edited:
 * above it when there's room, below it otherwise, and only as a last resort
 * pinned inside the viewport (where the drag handle saves the day). Must run
 * AFTER the toolbar is in the DOM so its real (possibly wrapped) size is known.
 */
function positionToolbar(tb, el) {
  if (isMobileEditor()) { pinToolbarMobile(tb); return; }   // phone: fixed bar above the keyboard
  const r = el.getBoundingClientRect();
  const th = tb.offsetHeight, tw = tb.offsetWidth;
  let top;
  if (r.top - th - 10 >= 8) top = r.top - th - 10;                      // above the element
  else if (r.bottom + 10 + th <= window.innerHeight - 8) top = r.bottom + 10;  // below it
  else top = Math.max(8, window.innerHeight - th - 12);                 // pinned; drag to taste
  const left = Math.max(8, Math.min(r.left, window.innerWidth - tw - 8));
  tb.style.top = `${top + window.scrollY}px`;
  tb.style.left = `${left + window.scrollX}px`;
}

/**
 * Phone toolbar placement: ride the VISUAL viewport's bottom edge, which is the
 * top of the on-screen keyboard while typing (iOS overlays the keyboard without
 * shrinking the layout viewport, so position:fixed;bottom:0 would sit UNDER it).
 * The stylesheet makes #kiln-toolbar a full-width fixed bar; this keeps its
 * `top` glued to visualViewport height/offset until the toolbar leaves the DOM.
 */
function pinToolbarMobile(tb) {
  const vv = window.visualViewport;
  const place = () => {
    if (!tb.isConnected) { off(); return; }   // self-unhooks on the tick after removal
    const top = vv ? vv.offsetTop + vv.height - tb.offsetHeight
      : window.innerHeight - tb.offsetHeight;
    tb.style.top = `${Math.max(0, Math.round(top))}px`;
    tb.style.left = '0px';
  };
  const off = () => {
    if (!vv) return;
    vv.removeEventListener('resize', place);
    vv.removeEventListener('scroll', place);
  };
  if (vv) {
    vv.addEventListener('resize', place);
    vv.addEventListener('scroll', place);
  }
  tb._kilnVvOff = off;   // removeToolbar unhooks promptly (place() is the fallback)
  place();
}

/** Drag anywhere on the toolbar chrome (not its buttons/inputs) to move it. */
function makeToolbarDraggable(tb) {
  if (isMobileEditor()) return;   // phone: the bar is pinned above the keyboard — never draggable
  let drag = null;
  tb.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, select, a')) return;
    drag = { x: e.clientX, y: e.clientY, left: parseFloat(tb.style.left) || 0, top: parseFloat(tb.style.top) || 0 };
    tb.setPointerCapture(e.pointerId);
    tb.classList.add('kiln-tb-dragging');
    e.preventDefault();
  });
  tb.addEventListener('pointermove', (e) => {
    if (!drag) return;
    tb.style.left = `${drag.left + e.clientX - drag.x}px`;
    tb.style.top = `${drag.top + e.clientY - drag.y}px`;
  });
  const end = () => { drag = null; tb.classList.remove('kiln-tb-dragging'); };
  tb.addEventListener('pointerup', end);
  tb.addEventListener('pointercancel', end);
}

/** The text toolbar, named for a screen reader: the toolbar, each button, the on/off ones (keyboard.js). */
function nameTextTools(tb, name) {
  tb.setAttribute('role', 'toolbar');
  tb.setAttribute('aria-label', `Text tools: ${name}`);
  tb.querySelectorAll('[data-cmd]').forEach(b => {
    const said = TOOL_NAMES[b.dataset.cmd];
    if (said) b.setAttribute('aria-label', said);
    if (TOGGLES.includes(b.dataset.cmd)) b.setAttribute('aria-pressed', 'false');
  });
  tb.querySelector('.kiln-style-select')?.setAttribute('aria-label', 'Text style');
  tb.querySelector('.kiln-href-input:not([data-act])')?.setAttribute('aria-label', 'Where this link goes');
}

const TB_GRIP = '<span class="kiln-tb-grip" title="Drag to move this toolbar" aria-hidden="true">⠿</span>';

function renderToolbar(el, key, opts = {}) {
  removeToolbar();
  const tb = document.createElement('div');
  tb.id = 'kiln-toolbar';
  // A formatted text from a content file: only what Markdown can hold
  // (no underline, no site styles), and Done/Revert write Markdown back.
  const md = !!opts.markdown;
  const isLink = !md && el.tagName === 'A';
  const plain = !md && el.hasAttribute('data-cms-plain');
  // A single paragraph, heading or line cannot hold a list or a block style (one-paragraph.js): those say why instead
  const oneBlock = !md && !holdsBlocks(el.tagName);
  const noList = oneBlock ? ' aria-disabled="true"' : '';
  const styles = !md && Array.isArray(cfg.styles) ? cfg.styles : [];
  const LINK_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';
  const IMG_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
  const HIST_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l3 2"/></svg>';
  tb.innerHTML = `
    ${TB_GRIP}
    ${md ? `<span class="kiln-tb-label" title="${escapeHtml(opts.label)}">${escapeHtml(opts.label)}</span>`
    : `<span class="kiln-tb-label" title="${escapeHtml(key)}">${escapeHtml(readableName(key))}</span>`}
    ${plain ? '' : `
      <select class="kiln-style-select" title="Text format and site styles">
        <option value="">Style</option>
        <optgroup label="Format">
          <option value="fmt:p">Body</option>
          <option value="fmt:h2">Heading</option>
          <option value="fmt:h3">Subheading</option>
          <option value="fmt:blockquote">Quote</option>
        </optgroup>
        ${styles.length ? `<optgroup label="Site styles">
          ${styles.map(s => `<option value="cls:${escapeHtml(s.class)}">${escapeHtml(s.label)}</option>`).join('')}
        </optgroup>` : ''}
      </select>
      <button class="kiln-tb-fmt" data-cmd="bold" title="Bold"><b>B</b></button>
      <button class="kiln-tb-fmt" data-cmd="italic" title="Italic"><i>I</i></button>
      ${md ? '' : '<button class="kiln-tb-fmt" data-cmd="underline" title="Underline"><u>U</u></button>'}
      <button class="kiln-tb-fmt" data-cmd="insertUnorderedList" title="${oneBlock ? NO_LIST_TITLE : 'Bullet list'}"${noList}>≔</button>
      <button class="kiln-tb-fmt" data-cmd="insertOrderedList" title="${oneBlock ? NO_LIST_TITLE : 'Numbered list'}"${noList}>1.</button>
      <button class="kiln-tb-fmt" data-cmd="link" title="Turn selection into a link">${LINK_ICON}</button>
      ${md ? '' : `<button class="kiln-tb-fmt" data-cmd="img" title="Insert an image at the cursor">${IMG_ICON}</button>
      <button class="kiln-tb-fmt" data-cmd="doc" title="Upload a document (PDF, doc…) and insert it at the cursor">📄</button>`}
      <button class="kiln-tb-fmt kiln-tb-clear" data-cmd="removeFormat" title="Clear formatting">Clear</button>`}
    ${isLink ? `<input class="kiln-href-input" type="text" value="${escapeHtml(el.getAttribute('href') || '')}" title="Where this links to" placeholder="/page.html or https://…">
      <button class="kiln-tb-fmt kiln-tb-attach" data-cmd="attach" title="Upload a file (PDF, doc…) and point this link at it">Attach file…</button>` : ''}
    ${hasFeature('ai') && !md ? '<button class="kiln-tb-fmt" id="kiln-ai" data-cmd="ai" title="AI assist: improve, shorten, change tone, translate">✨</button>' : ''}
    <span class="kiln-tb-gap"></span>
    ${md ? '' : `<button class="kiln-tb-fmt" data-cmd="hist" title="This section's history: undo to a previous version">${HIST_ICON}</button>`}
    <button class="kiln-tb-save" title="Keep this edit (you can still Esc-revert until you click away)">Done</button>
    <button class="kiln-tb-cancel" title="Throw away this edit (Esc)">Revert</button>`;
  nameTextTools(tb, md ? opts.label : readableName(key));
  tb._kilnFor = el;
  tb._kilnLeave = md ? () => opts.onSave() : () => commitEdit(el, key);
  // A button pressed from the keyboard works on the words selected before Tab came here
  tb.addEventListener('click', (e) => { if (e.detail === 0 && e.target.closest?.('.kiln-tb-fmt')) backToBox(tb, el); }, true);
  document.body.appendChild(tb);
  positionToolbar(tb, el);
  makeToolbarDraggable(tb);

  tb.querySelectorAll('.kiln-tb-fmt').forEach(btn => {
    btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const cmd = btn.dataset.cmd;
      if (cmd === 'link') {
        linkDialog(el);
        return;   // the dialog hands the cursor back itself, with the selection as it was
      } else if (cmd === 'img') {
        insertInlineImage(el);
      } else if (cmd === 'doc') {
        const sel = window.getSelection();
        const savedRange = sel.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
        insertDocument(el, savedRange);
      } else if (cmd === 'attach') {
        const input = tb.querySelector('.kiln-href-input');
        const up = await uploadAnyFile();
        if (up && input) input.value = up.path;
      } else if (cmd === 'ai') {
        openAssistMenu(el, key, btn);
        return;   // the menu takes over — don't steal focus back to the field
      } else if (cmd === 'hist') {
        // Fields inside a repeat share their key across every block (each table
        // row reuses sd_notes etc.), so per-field history is ambiguous — track
        // and restore the CONTAINER, which is also how these fields publish.
        const rep = el.closest('[data-cms-repeat]');
        fieldHistoryPanel(rep ? rep.getAttribute('data-cms-repeat') : key, !!rep);
        return;
      } else if (BLOCK_CMDS.includes(cmd)) {
        if (oneBlock) { setStatus(NO_LIST_HERE, 'idle'); el.focus(); return; }
        el.focus();
        pressList(el, cmd, browserList());
        return;
      } else {
        const look = pressedLook(cmd);
        if (look) openedWith.pressed.add(look);   // with nothing selected Chrome says nothing of it, and writes it with the next letter
        document.execCommand(cmd, false, null);
      }
      el.focus();
    });
  });
  const styleSelect = tb.querySelector('.kiln-style-select');
  if (styleSelect) {
    styleSelect.addEventListener('mousedown', (e) => e.stopPropagation());
    styleSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      const value = styleSelect.value;
      styleSelect.value = '';
      if (!value) return;
      const sel = window.getSelection();
      const inField = sel.rangeCount && el.contains(sel.anchorNode);
      if (value.startsWith('fmt:')) {
        if (oneBlock) { setStatus(NO_FORMAT_HERE, 'idle'); el.focus(); return; }
        // Block format: works on the block the cursor is in (no selection needed).
        if (!inField) { el.focus(); }
        document.execCommand('formatBlock', false, value.slice(4));
      } else if (value.startsWith('cls:')) {
        const cls = value.slice(4);
        if (inField && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const span = document.createElement('span');
          span.className = cls;
          try {
            range.surroundContents(span);
          } catch {
            span.appendChild(range.extractContents());
            range.insertNode(span);
          }
        } else {
          setStatus('Select some text first, then pick a site style', 'idle');
        }
      }
      el.focus();
    });
  }
  tb.querySelector('.kiln-tb-save').onclick = (e) => { e.stopPropagation(); if (md) opts.onSave(); else commitEdit(el, key); };
  tb.querySelector('.kiln-tb-cancel').onclick = (e) => { e.stopPropagation(); if (md) opts.onCancel(); else cancelEditing(); };
}

/**
 * The toolbar's link button: the editor's own dialog, where the browser's
 * box used to ask (link-dialog.js says what it reads and what an address may
 * be, which is what it always was). The edit stays open underneath: when the
 * dialog goes, by any way out, the cursor is back in the field with the
 * selection as it was, and only then is the link made, changed or taken off.
 */
function linkDialog(el) {
  const sel = window.getSelection();
  const range = sel.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  // The link the whole selection is inside, if there is one (never the field itself, when the field is a link).
  const node = range ? range.commonAncestorContainer : null;
  const found = (node && node.nodeType === 1 ? node : node?.parentElement)?.closest('a');
  const link = found && found !== el && el.contains(found) ? found : null;
  // Words that stand in a link already (a card that is one): a browser ends the one round them where another begins, and the card falls apart.
  if (!link && el.closest('a[href]')) { setStatus(LINK_IN_LINK, 'idle'); el.focus(); return; }
  if (!link && (!range || range.collapsed)) {
    setStatus(LINK_NEEDS_WORDS, 'idle');
    el.focus();
    return;
  }
  const copy = linkDialogCopy(link ? link.getAttribute('href') || '' : null);
  let then = null;   // what the chosen button does, once the dialog is away and the selection is back
  const back = () => {
    el.focus();
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
    then?.();
  };
  const m = modal(`
    <h3>${copy.title}</h3>
    <label>Link to
      <input type="text" id="kiln-link-url" value="${escapeHtml(copy.value)}" placeholder="https://… or /page"
        autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <p class="kiln-dim">A web address, or a page of this site such as /about.</p>
    <div class="kiln-modal-actions">
      ${copy.remove ? '<button class="kiln-btn-ghost" id="kiln-link-remove">Remove link</button>' : ''}
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-link-go">${copy.go}</button>
    </div>`, { onClose: back });
  m.classList.add('kiln-keeps-edit');   // a click in here is not a click away from the field
  const input = m.querySelector('#kiln-link-url');
  input.select();
  const finish = (fn) => { then = fn; m._kilnClose(); };
  const go = () => {
    const url = fullAddress(input.value);   // as typed, a plain domain or email made whole: the field's sanitizer decides what stays, when the edit is kept
    if (!url) { input.focus(); return; }
    finish(() => { if (link) link.setAttribute('href', url); else document.execCommand('createLink', false, url); });
  };
  m.querySelector('#kiln-link-go').onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  const remove = m.querySelector('#kiln-link-remove');
  if (remove) remove.onclick = () => finish(() => link.replaceWith(...link.childNodes));
}

function removeToolbar() {
  const tb = document.getElementById('kiln-toolbar');
  if (!tb) return;
  tb._kilnVvOff?.();   // drop the visualViewport listeners the mobile pin added
  tb.remove();
  // A resize handle belongs to the toolbar that was just open. Its own
  // click-away never fires when the next click lands on a field (the field
  // stops the event), which left the handle stranded on the page.
  document.querySelectorAll('.kiln-img-handle').forEach(h => h.remove());
}

// The panel a dialog was opened over (opts.over), set aside until that dialog is put away.
let modalUnder = null;

/**
 * The editor's dialog. One at a time: opening one replaces the one that is
 * open. Except `opts.over`, for a dialog that tells the person something
 * about the panel they are in (the sign-in has ended): the panel is set aside
 * with everything typed into it and comes back, as it was, when the dialog is
 * put away. `opts.onClose` runs when the dialog is put away.
 */
function modal(bodyHtml, opts = {}) {
  let open = document.getElementById('kiln-modal');
  if (opts.over && open?.dataset.over) { open._kilnClose(); open = document.getElementById('kiln-modal'); }   // a second look at the same thing
  if (opts.over && open) {
    modalUnder = open;
    open.id = 'kiln-modal-under';
    open.style.display = 'none';
  } else if (!opts.over) {
    // Put a dialog that was over a panel away properly first, so that it leaves nothing behind.
    if (open?.dataset.over) { open._kilnClose(); open = document.getElementById('kiln-modal'); }
    open?.remove();
    modalUnder?.remove();
    modalUnder = null;
  }
  // Where the keyboard was: it goes back there when the dialog is put away.
  const cameFrom = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const wrap = document.createElement('div');
  wrap.id = 'kiln-modal';
  if (opts.over) wrap.dataset.over = '1';
  wrap.innerHTML = `<div class="kiln-modal-card" role="dialog" aria-modal="true" tabindex="-1">`
    + `<button class="kiln-modal-x" data-close aria-label="Close">✕</button>`
    + `<div class="kiln-modal-body">${bodyHtml}</div></div>`;
  // On a phone the keyboard is laid over the page (iOS; Chrome on Android by default), and a dialog
  // pinned to the bottom of the screen had Save and Cancel under it while typing. It keeps to the
  // screen that is left above the keyboard, as the toolbar does (pinToolbarMobile).
  const vv = window.visualViewport;
  const fitView = (e) => {
    if (!wrap.isConnected) return;
    const shorter = vv.height < window.innerHeight - 1 || vv.offsetTop > 0;
    wrap.style.top = shorter ? `${Math.round(vv.offsetTop)}px` : '';
    wrap.style.bottom = shorter ? 'auto' : '';
    wrap.style.height = shorter ? `${Math.round(vv.height)}px` : '';
    // (the ⌘K palette is full screen: it fills what is left above the keyboard, with no gap under it)
    wrap.firstElementChild.style.maxHeight = shorter ? `${Math.round(vv.height * (wrap.classList.contains('kiln-palette-wrap') ? 1 : 0.96))}px` : '';
    // and as the keyboard comes up, the field being typed in stays in sight, clear of the row of
    // buttons kept at the dialog's bottom (only then: a scroll of the screen leaves the panel where it is)
    const at = document.activeElement;
    if (shorter && e?.type === 'resize' && wrap.contains(at) && at.matches('input, textarea, select')) at.scrollIntoView({ block: 'center' });
  };
  let onPhone = false;
  try { onPhone = !!vv && matchMedia(MOBILE_MQ).matches; } catch { /* before the editor's constants exist: as a wide screen */ }
  if (onPhone) { vv.addEventListener('resize', fitView); vv.addEventListener('scroll', fitView); }
  const close = () => {
    const shown = wrap.isConnected;
    const hadFocus = wrap.contains(document.activeElement);
    wrap.remove();
    if (onPhone) { vv.removeEventListener('resize', fitView); vv.removeEventListener('scroll', fitView); }
    document.removeEventListener('keydown', onKey, true);
    if (!shown) return;
    if (opts.over && modalUnder && !document.getElementById('kiln-modal')) {
      if (modalUnder.isConnected) { modalUnder.id = 'kiln-modal'; modalUnder.style.display = ''; }
      modalUnder = null;
    }
    // The keyboard goes back to where it was (a choice inside may send it on, in onClose)
    if (hadFocus || document.activeElement === document.body) {
      // A menu item the dialog was opened from has gone with its menu: the Kiln button the menu belongs to
      const back = cameFrom?.isConnected && cameFrom.getClientRects().length ? cameFrom
        : document.querySelector('#kiln-modal .kiln-modal-card') || (cameFrom?.closest('#kiln-fab-wrap') ? document.getElementById('kiln-fab') : null);
      back?.focus({ preventScroll: true });
    }
    opts.onClose?.();
  };
  wrap._kilnClose = close;
  wrap.addEventListener('click', (e) => {
    if (wrap.dataset.busy) return;   // being sent (the set sheet): it stays until the sending has ended
    if (e.target === wrap || e.target.closest('[data-close]')) close();
  });
  // Esc closes; Tab is trapped inside the dialog so keyboard focus can't wander
  // onto the page behind it.
  const onKey = (e) => {
    if (!wrap.isConnected) { document.removeEventListener('keydown', onKey, true); return; }   // taken off the page without its Close: it hears nothing more
    if (wrap.id !== 'kiln-modal') return;   // set aside under another dialog: that one has the keyboard
    if (e.key === 'Escape') { e.stopPropagation(); if (!wrap.dataset.busy) close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...wrap.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')]
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!f.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }   // from the card itself, or from outside
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  nameDialog(wrap.querySelector('.kiln-modal-card'));
  document.body.appendChild(wrap);
  // the first field that can be seen (one in a part still hidden would leave the keyboard behind the dialog)
  ([...wrap.querySelectorAll('input')].find(i => i.getClientRects().length) || wrap.querySelector('.kiln-modal-card')).focus();
  return wrap;
}

/** A dialog is called what its own heading says; one with no heading, by its first line or field. */
function nameDialog(card) {
  if (!card || card.hasAttribute('aria-labelledby') || card.hasAttribute('aria-label')) return;
  const head = card.querySelector('.kiln-modal-body h1, .kiln-modal-body h2, .kiln-modal-body h3, .kiln-modal-body h4');
  if (head) {
    if (!head.id) head.id = `kiln-dialog-name-${++dialogNames}`;
    card.setAttribute('aria-labelledby', head.id);
    return;
  }
  const field = card.querySelector('.kiln-modal-body input, .kiln-modal-body textarea');
  const said = field?.getAttribute('aria-label') || field?.getAttribute('placeholder') || card.querySelector('.kiln-modal-body')?.textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (said) card.setAttribute('aria-label', said);
}

/**
 * The whole-page restore that waits for Publish, or null. One of whose parts
 * was taken out again (a row removed in the publish sheet, a draft saved) is
 * no longer the whole page going back: it is let go, and that is said
 * (restore-page.js).
 */
function restoreWaiting() {
  if (state.restoring && !restoreHolds(state.restoring, state.pending.keys())) {
    state.restoring = null;
    setStatus(RESTORE_NOT_WHOLE, 'idle', { hold: 9000 });
  }
  return state.restoring;
}

function refreshPublishButton() {
  restoreWaiting();
  // The number of things the publish sheet lists: every change to a list is one, as every edit to a field is.
  const n = changeCount();
  state.shownCount = n;   // kept with the saved copy of the edits, so the offer to bring them back says this number too
  // An invited editor on a page they cannot change at all has nothing to
  // publish, discard or schedule here. A greyed Publish that never wakes said
  // nothing of why: those three are left out of the menu, and the status line
  // says which pages are theirs. The rest of the menu stays, with Sign out.
  const closed = nothingToChangeHere();
  // A queued upload with no field edit still needs a Publish to commit it.
  const anything = !closed && !!(n || state.pendingBinaries.size || state.pendingStructural.length || state.restoring);
  const btn = document.getElementById('kiln-publish');
  // The same action, always in sight beside the pencil while something is unpublished.
  const quick = document.getElementById('kiln-publish-quick');
  if (mode === 'editor' && state.scope?.mode === 'review') {
    if (btn) btn.hidden = true;
    if (quick) quick.hidden = true;
    const d = document.getElementById('kiln-draft');
    if (d) d.hidden = true;
    return;
  }
  // Suggest-mode editors propose — same button, honest label.
  const today = publishLabel(n, { suggest: isSuggestMode() });
  // "Several pages together": the button counts everything a set would send, and is live with edits on other pages only.
  const across = !closed && way() === 'together' ? acrossNow() : null;
  const label = across?.label || today;
  const live = anything || !!across;
  if (btn) {
    btn.disabled = !live;
    btn.textContent = label;
    // A suggest-only editor on a page the site builds from content files has
    // nothing a suggestion can carry: the button is not in the menu there.
    btn.hidden = isSuggestMode() && !!state.page && !state.page.path && !anything;
    if (closed) btn.hidden = true;
  }
  if (quick) {
    quick.textContent = label;
    quick.hidden = !anything;
    if (across) quick.hidden = false;
    quick.disabled = false;
    placeQuickRow();
  }
  const badge = document.getElementById('kiln-fab-badge');
  if (badge) { badge.hidden = !live; badge.textContent = across?.total || n || (state.pendingBinaries.size || state.pendingStructural.length || state.restoring ? '•' : ''); }
  // The whole "unpublished edits" group appears only when there's something to act on.
  const grp = document.getElementById('kiln-grp-edits');
  // Edits waiting on other pages of this site, in this browser: "Waiting on other pages (n)". None, and nothing is shown.
  const others = closed ? [] : otherWaiting();
  const waitingBtn = document.getElementById('kiln-waiting');
  if (waitingBtn) { waitingBtn.style.display = others.length ? '' : 'none'; waitingBtn.textContent = waitingItemLabel(others.length); }
  // A tab with edits of its own listens too: another tab's set can publish them (onOtherTabStorage).
  if (others.length || (anything && mayPublishSet())) hearOtherTabs();
  if (grp) grp.hidden = !anything && !others.length;
  const discard = document.getElementById('kiln-discard');
  if (discard) discard.textContent = discardLabel(n);
  // Draft + Schedule + Share preview need actual PAGE edits (not just an uploaded
  // binary — and not source-file edits, which none of them can carry), and an
  // editor must be granted them (dataset.gated set by applyFeatureGating).
  const nHtml = closed ? 0 : state.pending.size;
  const sched = document.getElementById('kiln-schedule');
  if (sched) {
    // There while there is an edit to schedule or something scheduled to see (scheduled-changes.js).
    if (!sched.dataset.label) sched.dataset.label = sched.textContent;
    const nLater = nHtml || (sourceLater() && !closed ? state.pendingSource.size : 0);   // on a page a build makes, the edits are to content files
    const item = scheduleItem({ may: !sched.dataset.gated, edits: nLater, scheduled: state.scheduled, label: sched.dataset.label });
    sched.style.display = item.show ? '' : 'none';
    sched.textContent = item.label;
    // With nothing unpublished, the group holds "Scheduled changes (N)" alone: no heading and no Discard.
    if (grp) {
      grp.hidden = !anything && !item.show && !others.length;
      for (const el of grp.querySelectorAll('.kiln-fab-label, #kiln-discard')) el.style.display = anything ? '' : 'none';
      // The group's heading stays over "Waiting on other pages"; Discard edits does not.
      if (others.length) for (const el of grp.querySelectorAll('.kiln-fab-label')) el.style.display = '';
    }
  }
  const draftBtn = document.getElementById('kiln-draft');
  if (draftBtn) draftBtn.style.display = (nHtml && !draftBtn.dataset.gated) ? '' : 'none';
  const shareBtn = document.getElementById('kiln-sharepreview');
  if (shareBtn) shareBtn.style.display = (nHtml && !shareBtn.dataset.gated) ? '' : 'none';
  savePendingToStorage();
  guideSync();   // the demo guide follows the page's state (a no-op anywhere else)
}

function disablePublish(yes) {
  const off = yes || !(state.pending.size || state.pendingSource.size || (way() === 'together' && otherWaiting().length > 0));
  for (const id of ['kiln-publish', 'kiln-publish-quick']) {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = off;
  }
}

/**
 * How far down the screen the site's own bars reach from the top: a header it
 * keeps there, and at the top of the page a banner or an announcement over it
 * (under-bar.js isSiteBar).
 */
function siteBarsBottom() {
  const screen = { width: window.innerWidth, height: window.innerHeight, atTop: window.scrollY < 4 };
  let from = 0;
  for (let i = 0; i < 5; i++) {
    const at = document.elementsFromPoint(Math.round(screen.width / 2), from + 10).find(e => (!isKilnChrome(e) || e.closest('body > [data-kiln-notice]')) && e !== document.documentElement && e !== document.body);
    let reach = 0;
    for (let n = at; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const r = n.getBoundingClientRect(), pos = getComputedStyle(n).position;
      if (isSiteBar({ top: r.top, bottom: r.bottom, width: r.width, pinned: pos === 'fixed' || pos === 'sticky', named: n.matches('header, nav, [role="banner"]') }, from, screen)) reach = Math.max(reach, r.bottom);
    }
    if (reach <= from) break;
    from = reach;
  }
  return Math.round(from);
}

/** On a phone the line of words goes below the site's own bars: it used to lie on the site's logo. */
function placeStatus() {
  const el = document.getElementById('kiln-status');
  if (!el || el.hidden || !isMobileEditor() || el.closest('#kiln-topbar')) return;
  el.style.setProperty('--kiln-under', `${siteBarsBottom()}px`);
  if (statusPlaced) return;
  statusPlaced = true;
  let frame = 0;
  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; placeStatus(); }); }, { passive: true });
}

function setStatus(text, kind, opts) {
  const el = document.getElementById('kiln-status');
  if (!el) return;
  // "Published. Undo" keeps the line for its ten seconds. News that arrives
  // meanwhile is shown when it ends; a failure is shown at once.
  if (undoOffer && !opts?.offer) {
    if (kind !== 'error') { undoOffer.held = [text, kind, opts]; return; }
    endUndoOffer(false);
  }
  // A spinner rides alongside busy ('saving') states so publishing/uploading
  // reads as active work, not a frozen label. opts.href turns the whole line
  // into a link (e.g. "Live ✓ — view site", "Build failed — open commit").
  el.innerHTML = (kind === 'saving' ? '<span class="kiln-spin" aria-hidden="true"></span>' : '')
    + (opts?.href
      ? `<a class="kiln-status-link" href="${escapeHtml(opts.href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`
      : `<span>${escapeHtml(text)}</span>`)
    + (opts?.action ? `<button type="button" class="kiln-status-act" title="${escapeHtml(opts.action.title || '')}">${escapeHtml(opts.action.label)}</button>` : '');
  if (opts?.action) el.querySelector('.kiln-status-act').onclick = (e) => { e.stopPropagation(); opts.action.run(); };
  el.className = `kiln-status kiln-status--${kind}${opts?.action ? ' kiln-status--act' : ''}`;
  if (opts?.tag) el.dataset.tag = opts.tag; else delete el.dataset.tag;
  el.hidden = !text;   // nothing to say: no empty pill
  statusShown++;
  placeStatus();
  clearTimeout(statusHideTimer);
  if (opts?.signIn) signInLine = [text, kind, opts];
  // How long this line stays, and what follows it, is settled here, where the
  // line is really shown (went-live.js lineLeaves). "live ✓" is followed by the
  // resting line. That used to hang on a second timer, set when "live ✓" was
  // said and tied to a count of the lines shown by then. After an ordinary
  // publish "Published. Undo" can still have the line at that moment, with
  // "live ✓" waiting behind it; the count was then taken too early, the timer
  // found a newer line and did nothing, and the resting line never came.
  // The line that says who is signed in comes back after other news, and from then on it also says when the last publish went live.
  const leaves = lineLeaves({ kind, hold: opts?.hold, sticky: !!opts?.sticky, signIn: !!opts?.signIn, offer: !!opts?.offer, rest: !!opts?.rest,
    phone: isMobileEditor(), signInWaiting: !!signInLine });
  if (!leaves) return;
  statusHideTimer = setTimeout(() => {
    if (leaves.then === 'sign-in') setStatus(withLastLive(signInLine[0], state.lastLive), signInLine[1], signInLine[2]);
    else if (leaves.then === 'rest') restStatus();
    else el.hidden = true;
  }, leaves.after);
}

// ─── Crash-proof pending edits ───────────────────────────────────────────────

function pendingStorageKey() {
  // An app's edits are the app's: they go with the person from page to page, without a load in between.
  if (drawnByReact(cfg)) return `kiln_pending:${cfg.repo}:(app)`;
  return `kiln_pending:${cfg.repo}:${state.page?.path || location.pathname}`;
}

function savePendingToStorage() {
  // Not before the restore offer has read what an earlier visit left. An
  // invited editor's first presence answer refreshes the Publish button during
  // boot, with nothing staged yet, and that used to erase the saved edits
  // before they could be offered back.
  if (!keptReady) return;
  syncKeptFiles();
  try {
    // Edits to the page's own fields, and to the content files of a generated page.
    const own = draftRecord(withOpenBox(state.pending), withOpenSource(state.pendingSource), Date.now(), state.typed, state.shownCount);
    const record = drawnByReact(cfg) ? besideOtherTab(own) : own;
    // A waiting restore is kept beside them as a small mark, never the file's text (restore-page.js).
    // With no edits to keep the mark is left as it is: this runs with nothing staged before an
    // earlier visit's edits are brought back, and the mark that came with them is read then.
    if (record && state.restoring) localStorage.setItem(restoreMarkKey(), JSON.stringify(restoreMark(state.restoring)));
    else if (record) localStorage.removeItem(restoreMarkKey());
    // What put-back edits rest on is kept for those still waiting; one published or dropped starts afresh.
    state.before = record ? keepWaiting(priorHere(), record.edits, record.source) : null;
    // Nothing is waiting here: the copy goes, unless another person made it. They find it when they sign in again.
    if (!record) { if (emptyPageClears(localStorage.getItem(pendingStorageKey()), signedInAs())) localStorage.removeItem(pendingStorageKey()); return; }
    const plain = JSON.stringify(record);
    // What is known of this page goes beside the edits, so that they can be published without the
    // page open (saved-edits.js pageRecord). It is an addition: if it cannot be made, or there is
    // room for the edits and not for it, the copy is written as it always was.
    let whole = plain;
    try { whole = JSON.stringify(pageRecord(record, pageFacts(record))); } catch { whole = plain; }
    try { localStorage.setItem(pendingStorageKey(), whole); }
    catch (err) {
      if (whole === plain) throw err;
      localStorage.setItem(pendingStorageKey(), plain);
    }
  } catch {
    // No room for the copy. An older copy left in its place would hold room for edits that may be gone: remove it.
    try { localStorage.removeItem(pendingStorageKey()); } catch { /* storage blocked */ }
    noRoom();
  }
}

/**
 * What this page knows while it is open and a saved copy needs in order to
 * be published without it: the page's file, address, title and the version
 * of the file that was read; for each edit, what the file held for that part
 * (what confirmOverwrites compares), a list as it showed before the edit
 * (what listsWaiting hands editsForFile), and whether the part is shared
 * across pages (found as publishNow finds it); for each content-file field,
 * what it held when the page was read (sourceWas); and who is signed in, so
 * that the next person to sign in on this browser is not handed these edits as
 * their own. Nothing in the demo, which publishes into the browser, and only
 * the person for a page whose file is not known.
 */
function pageFacts(record) {
  if (cfg.sandbox) return {};
  if (!state.page?.path) return { by: signedInAs() };
  const more = Object.create(null);
  const baseline = state.baseline || {};
  // An edit put back after a reload keeps what it was made against, never this newer reading (before.js).
  const prior = keepWaiting(priorHere(), record.edits, record.source);
  for (const [key, v] of Object.entries(record.edits)) {
    const m = {};
    const c = carried(prior, key);
    if (c && c.was !== undefined) m.was = c.was;
    else if (Object.hasOwn(baseline, key) && typeof baseline[key] === 'string') m.was = baseline[key];
    if (v.html !== undefined && isListKey(key)) {
      if (c && c.base !== undefined) m.base = c.base;
      else if (typeof state.undoBase.get(key) === 'string') m.base = state.undoBase.get(key);
    }
    if (v.attrs) {
      const names = Object.keys(v.attrs), at = attrsInFile(key, names);
      const was = Object.fromEntries(names.map((a, i) => [a, c?.attrs && Object.hasOwn(c.attrs, a) ? c.attrs[a] : at[i]]).filter(([, w]) => typeof w === 'string'));
      if (Object.keys(was).length) m.attrs = was;
    }
    let el = null;
    try { el = document.querySelector('[data-cms="' + key + '"]'); } catch { el = null; }
    if (el && el.closest('[data-cms-partial]')) m.shared = true;
    more[key] = m;
  }
  const was = Object.create(null);
  for (const ref of Object.keys(record.source || {})) {
    const held = prior && Object.hasOwn(prior.sourceWas || {}, ref) ? prior.sourceWas[ref] : sourceWas(ref);
    if (held !== undefined) was[ref] = held;
  }
  return {
    page: { path: state.page.path, url: location.pathname, title: document.title, sha: factsSha(prior, state.page.path, state.page.sha) },
    by: signedInAs(),
    more, sourceWas: was,
  };
}

/** What this page's file holds for some attributes of a part: null for what it does not say. The file is read into parts once. */
let filed = { text: null, fields: null };
function attrsInFile(key, names) {
  const text = state.page?.text;
  if (typeof text !== 'string') return names.map(() => null);
  if (filed.text !== text) filed = { text, fields: indexHtml(text).fields };
  return wordsUnder(text, names.map(attr => ({ key, attr })), filed.fields);
}

/** What edits put back on this page were made against (before.js), or null. */
function priorHere() {
  return state.before && state.page?.path && state.before.path === state.page.path ? state.before : null;
}

/** An app's saved copy is shared by every tab it is open in: what another tab keeps there stays (saved-edits.js besideOtherTabs). */
const appRefs = new Set();      // the texts this tab has staged, or let go of
function besideOtherTab(record) {
  for (const ref of Object.keys(record?.source || {})) appRefs.add(ref);
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(pendingStorageKey())); } catch { /* none, or not to be read */ }
  return stored && copyIsMine(stored, signedInAs()) ? besideOtherTabs(record, stored, appRefs) : record;
}

/** The same for the box of a content file's value: laid over the staged ones, as it would be staged. */
let openKept = false;           // the copy in the browser holds words of a box that is still open
function withOpenSource(pending) {
  const a = sourceActive;
  if (!a?.surface || a.rich || a.addressOnly || a.taken) return pending;
  const held = a.surface.cloneNode(true);
  for (const br of held.querySelectorAll('br')) br.replaceWith('\n');
  const words = reactOn ? typedInReact({ ...a, surface: held }) : held.textContent;
  if (words === a.originalText || !typedValue(words, a.parsed.type).ok) return pending;
  const value = keptText(words, a.parsed.type), prev = pending.get(a.ref), f = state.sourceFields?.get(a.ref);
  if (reactOn && !value.trim()) return pending;
  openKept = true;
  return new Map(pending).set(a.ref, { value, ...(a.parsed.type && { type: a.parsed.type }),
    ...(f?.react && { was: prev?.was ?? String(state.sourceBase.get(a.ref) ?? ''), page: prev?.page ?? location.pathname }) });
}

// Words typed in a box that is still open are kept like a finished edit: a
// reload or a closed tab offers them back. A box inside a list is kept as the
// whole list, with the box's words as they are now.
function withOpenBox(pending) {
  const el = state.active, key = el && el.getAttribute('data-cms');
  if (!key || el.hasAttribute(SOURCE_ATTR)) return pending;
  // A part that is being left is not open any more: what leaves it stages its words, or gives them up.
  if (el.contentEditable !== 'true') return pending;
  const list = el.closest('[data-cms-repeat]');
  if (list) {
    const plain = el.hasAttribute('data-cms-plain');
    const now = fieldValue(heldHtml(el), plain, el);
    const before = typeof activeOriginalHtml === 'string' ? fieldValue(heldHtml(el, activeOriginalHtml), plain, el) : undefined;
    return openListEdit(pending, list.getAttribute('data-cms-repeat'), { now, before, listHtml: now === before ? null : openListHtml(list, el, now) });
  }
  return openBoxEdit(pending, key, fieldValue(heldHtml(el), el.hasAttribute('data-cms-plain'), el),
    state.undoBase.has(key) ? fieldValue(heldHtml(el, state.undoBase.get(key)), el.hasAttribute('data-cms-plain'), el) : undefined);
}
/** The list as it would be staged, with the open box `el` holding `value` (the box's words as its field keeps them). */
function openListHtml(list, el, value) {
  const at = [...list.querySelectorAll('[data-cms]')].indexOf(el);
  const clone = containerCleanHtml(list);
  const twin = at < 0 ? null : clone.querySelectorAll('[data-cms]')[at];
  if (!twin || twin.getAttribute('data-cms') !== el.getAttribute('data-cms')) return null;
  twin.innerHTML = value;
  return stagedListHtml(clone);
}
// What is typed counts while it is typed (typing-counts.js). A short moment
// after the last key the count and the Publish button's words are drawn again
// and the copy kept in the browser is written (refreshPublishButton ends by
// writing it), all reading the staged edits with the open part laid over them.
// Nothing is staged here and Undo is given no step: the part is staged once,
// when it is left, so one Undo still takes back all that was typed in it.
const typingPause = afterLastKey(() => { if (state.active) refreshPublishButton(); else if (sourceActive) savePendingToStorage(); }, TYPING_PAUSE);
document.addEventListener('input', (e) => {
  if (!state.active && sourceActive?.surface?.contains(e.target)) { typingPause.key(); return; }
  if (!state.active || !state.active.contains(e.target)) return;
  markBlank(state.active);
  typingPause.key();
}, true);
// The page is going, or going out of sight: at once, not after the short moment.
const saveTypingNow = () => { if (state.active || sourceActive?.surface) typingPause.now(); };
window.addEventListener('pagehide', saveTypingNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveTypingNow(); });

/** Where the browser keeps the mark of a waiting whole-page restore, beside this page's saved edits. */
function restoreMarkKey() { return 'kiln:restoring:' + pendingStorageKey(); }

/** `all`: what other tabs keep in an app's one copy goes too (the person was shown it, and said so). */
function clearSavedPending({ all = false } = {}) {
  for (const ref of state.pendingSource.keys()) appRefs.add(ref);
  const theirs = !all && drawnByReact(cfg) ? besideOtherTab(null) : null;
  try {
    if (theirs) localStorage.setItem(pendingStorageKey(), JSON.stringify(theirs)); else localStorage.removeItem(pendingStorageKey());
    localStorage.removeItem(restoreMarkKey());
  } catch { /* ignore */ }
  keptHere.clear();
  if (keptReady && !cfg.sandbox) forgetFiles(pendingStorageKey()).catch(() => {});
}

// Uploads waiting for Publish are kept beside the saved edits (pending-files.js),
// so "Pick up where you left off?" brings the pictures back too.
const keptHere = new Set();   // repo paths this page load has written to the browser's store
const keptSure = new Set();   // of those, the ones the store said it holds (leaving asks nothing only for these)
let keptReady = false;        // true once offerPendingRestore has read what an earlier visit left

/** Make what is kept match what is queued. With no edits staged, a queued file is an orphan: keep none. */
function syncKeptFiles() {
  if (!keptReady || cfg.sandbox) return;
  const page = pendingStorageKey();
  const queued = state.pending.size || state.pendingSource.size ? [...state.pendingBinaries.keys()] : [];
  const { add, remove } = syncPlan(queued, [...keptHere]);
  for (const path of add) {
    keptHere.add(path);
    keepFile(page, path, state.pendingBinaries.get(path)).then(() => keptSure.add(path), () => keptHere.delete(path));
  }
  if (remove.length) {
    for (const path of remove) { keptHere.delete(path); keptSure.delete(path); }
    forgetFiles(page, remove).catch(() => {});
  }
}

/** If the tab crashed/closed with staged edits, offer to bring them back. */
function offerPendingRestore() {
  // Read the uploads an earlier visit left before anything here can tidy them away.
  const kept = cfg.sandbox ? Promise.resolve([]) : keptFiles(pendingStorageKey()).catch(() => []);
  keptReady = true;   // but not while the question below is on the screen
  // Back from "Sign in again" in this tab: the edits are put back without asking.
  let back = false;
  try { back = sessionStorage.getItem(BACK_KEY) === '1'; sessionStorage.removeItem(BACK_KEY); } catch { /* private mode */ }
  let saved, ts, prior = null, mine = true;
  try {
    const stored = JSON.parse(localStorage.getItem(pendingStorageKey()));
    // A copy another person made in this browser is never put back by itself: it is offered, with the question.
    mine = copyIsMine(stored, signedInAs());
    // What these edits were made against, read now: the copy itself can be rewritten before an answer is given.
    prior = priorFacts(stored);
    // A content-file edit comes back only to a field that is on this page and can be edited now.
    saved = readDraft(stored, { keep: keptFor(way()), known: (ref) => (drawnByReact(cfg) ? reactMayEdit(parseSourceRef(ref)) : !!state.sourceFields?.get(ref)?.els.some(el => el.classList.contains('kiln-source-field') && !el.classList.contains('kiln-source-locked'))) });
    ts = stored?.ts;
  } catch { return; }
  if (!saved) return;
  // The demo starts over after a day, and what was not published goes with it.
  if (cfg.sandbox && Date.now() - ts > SANDBOX_TTL) { clearSavedPending(); return; }
  if (back && mine) { restoreSaved(saved, kept, true, false, prior); return; }
  // "Several pages together": the person's own waiting edits are put back without the question, by the same steps as "Restore edits".
  if (mine && way() === 'together' && saved.count) { restoreSaved(saved, kept, false, true, prior); return; }
  const names = [...Object.keys(saved.edits).map(readableName), ...Object.keys(saved.source).map(sourceName)];
  const when = new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // What was being typed when a sign-in ended (a comment, a note, a time) is offered back with the edits, or on its own.
  const typedName = saved.typed ? TYPED[saved.typed.where] : '';
  // Until it is answered nothing is written over what is kept: a start refreshes the Publish button with nothing staged
  // yet, and that took the edits away behind the question. Reloaded or closed with the question up, they are asked about again.
  let answered, chosen = false;
  keptReady = false;
  restoreAsked = new Promise((resolve) => { answered = () => { keptReady = true; resolve(); }; });
  const m = modal(`
    <h3>Pick up where you left off?</h3>
    <p class="kiln-dim">${saved.count ? `${mine ? 'You have' : 'Someone else who used this browser left'} ${saved.count} unpublished edit${saved.count > 1 ? 's' : ''} from
    ${when}
    on this page (${names.map(escapeHtml).join(', ')})${typedName ? `, and ${typedName}` : ''}.` : `${typedName.charAt(0).toUpperCase() + typedName.slice(1)} from ${when} is saved in this browser.`}</p>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" id="kiln-rest-no">${saved.count ? 'Discard them' : 'Discard it'}</button>
      <button class="kiln-btn-publish" id="kiln-rest-yes">${saved.count ? 'Restore edits' : 'Bring it back'}</button>
    </div>`, { onClose: async () => {
    if (chosen) return;
    chosen = true;
    // Closed without an answer: the person's own edits come back, where they can still be looked at and discarded. Somebody else's stay put away.
    keptReady = true;
    if (mine && saved.count) await restoreSaved(saved, kept, false, false, prior);
    answered();
  } });
  m.querySelector('#kiln-rest-no').onclick = () => { chosen = true; keptReady = true; clearSavedPending({ all: true }); m.remove(); answered(); };
  m.querySelector('#kiln-rest-yes').onclick = async () => { chosen = true; keptReady = true; await restoreSaved(saved, kept, false, false, prior); m.remove(); answered(); };
}

/** Put saved edits (what readDraft gives) back on the page, staged as they were. `kept` resolves to the uploads kept beside them. */
async function restoreSaved(saved, kept, signedInAgain, quiet = false, prior = null) {
  const hidBefore = notPutBack;   // parts applyKeyDom did not show: said when they came back on arrival
  // The pictures and files those edits added: queue them again, and show each
  // picture from the kept bytes (its address on the site does not exist yet).
  const files = filesToRestore(await kept, saved.edits, saved.source);
  for (const f of files) { state.pendingBinaries.set(f.path, f.base64); keptHere.add(f.path); keptSure.add(f.path); }
  for (const [key, edit] of Object.entries(saved.edits)) {
    const target = elementForKey(key);
    if (target && !state.pending.has(key)) beginKey(key, target);   // what Undo goes back to: the part before these edits
    state.pending.set(key, edit);
    const esc = CSS.escape(key);
    // applyKeyDom handles BOTH plain fields and repeat containers (re-wiring the
    // repeat). The old code skipped repeats, so the DOM showed the un-restored
    // content while Publish committed the restored html — publishing what wasn't
    // previewed. Also restore attr edits (href/src/style), which were dropped.
    if (edit.html !== undefined) applyKeyDom(key, edit.html);
    if (edit.attrs) {
      document.querySelectorAll(`[data-cms="${esc}"]`).forEach(n => {
        for (const [a, v] of Object.entries(edit.attrs)) {
          if (v === undefined || v === null) continue;
          if (a === 'style') showStyle(n, v); else n.setAttribute(a, v);
        }
      });
    }
    document.querySelectorAll(`[data-cms="${esc}"], [data-cms-repeat="${esc}"]`)
      .forEach(n => n.classList.add('kiln-modified'));
  }
  // The edits are staged again: they rest on what they were made against, not on this newer reading of the file (before.js).
  // Set only now: while the uploads were being read, a save with nothing staged would have cleared it.
  if (prior && state.page?.path && prior.path === state.page.path) state.before = prior;
  // A whole-page restore was waiting with these edits: it waits again, and its text is read when it is published.
  if (!cfg.sandbox && state.page?.path) {
    let mark = null;
    try { mark = readRestoreMark(localStorage.getItem(restoreMarkKey()), state.page.path); } catch { /* storage blocked */ }
    if (mark && restoreHolds(mark, state.pending.keys())) state.restoring = mark;
  }
  for (const f of files) {
    const url = siteAddress(f.path, cfg.root || '');
    const ext = (f.path.split('.').pop() || '').toLowerCase();
    if (!/^(png|jpe?g|webp|avif|gif)$/.test(ext)) continue;
    let preview = null;
    for (const img of document.querySelectorAll('img')) {
      if (img.closest(KILN_CHROME) || img.getAttribute('src') !== url) continue;
      if (!preview) {
        try { preview = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.base64), c => c.charCodeAt(0))], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` })); }
        catch { break; }
      }
      img.setAttribute('data-kiln-src', url);
      oneFile(img);
      img.src = preview;
    }
  }
  // Edits to content files: staged again, and shown in every place the value
  // appears; a new picture is shown from its kept bytes.
  const shownFrom = (path) => {
    const f = files.find(x => x.path === path);
    const ext = (String(path).split('.').pop() || '').toLowerCase();
    if (!f || !/^(png|jpe?g|webp|avif|gif)$/.test(ext)) return null;
    try { return URL.createObjectURL(new Blob([Uint8Array.from(atob(f.base64), c => c.charCodeAt(0))], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` })); }
    catch { return null; }
  };
  for (const [ref, entry] of Object.entries(saved.source)) {
    if (entry.upload) entry.display = shownFrom(entry.upload) || undefined;
    if (entry.md && entry.html) {
      // A picture put into a text: its page address was the browser's own, gone with the page.
      const holder = document.createElement('template');   // inert: nothing in it loads or runs
      holder.innerHTML = entry.html;
      for (const img of holder.content.querySelectorAll('img[data-kiln-md-src]')) {
        const name = img.getAttribute('data-kiln-md-src').split('/').pop();
        const file = files.find(x => x.path.split('/').pop() === name);
        const url = file && shownFrom(file.path);
        if (url) img.setAttribute('src', url);
      }
      entry.html = holder.innerHTML;
    }
    state.pendingSource.set(ref, entry);
    if (reactOn) reactField(ref, entry.was);
    syncSourceDom(ref);
  }
  refreshPublishButton();   // also rewrites the saved copy from what is staged: what was typed is taken out of it here
  const typedName = saved.typed ? resumeTyped(saved.typed) : '';
  // Counted now that they are staged, as the Publish and Discard buttons count them (edit-count.js).
  const nBack = saved.count ? changeCount() || saved.count : 0;
  if (signedInAgain) setStatus(backAfterSignIn(nBack, files.length, typedName, isSuggestMode()), 'saved');
  else if (quiet) { const hid = Math.max(0, notPutBack - hidBefore); setStatus(backLine(nBack, hid), hid ? 'error' : 'saved'); }
  else if (saved.count) setStatus(restoredLine(nBack, files.length), 'saved');
}

// What was typed into a panel is put back where it was typed: the panel is
// opened again with the words in it. Once the editor has finished starting
// (comments are set up after the saved edits are read).
let startedUp = false;
const onceStarted = [];
/** Put back what the saved copy held of a panel (saved-edits.js `typed`). Returns how the sentences call it. */
function resumeTyped(typed) {
  const open = {
    comment: () => resumeComment(typed),
    reply: () => resumeComment(typed),
    note: () => { keptNote = typed.text; },
    schedule: () => schedulePanel(typed.at),
    version: () => historyPanel({ sha: typed.sha, name: typed.text }),
  }[typed.where];
  if (startedUp) open(); else onceStarted.push(open);
  return TYPED[typed.where];
}
// The line typed under "What changed?" for a publish or a suggestion that was stopped: back in its box the next time it opens.
let keptNote = '';

function escapeHtml(s) {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * Neutralize dangerous URL schemes on href/src values. Attribute edits bypass
 * DOMPurify, so this is the gate. Allows relative/anchor/query URLs and the
 * http:, https:, mailto:, tel: schemes; everything else (javascript:, data:,
 * vbscript:, obfuscated "java\tscript:", …) collapses to a harmless '#'.
 */
function safeUrl(value) {
  const v = String(value);
  // Strip control + whitespace chars so "java\tscript:" can't slip past the scheme test.
  const stripped = v.replace(/[\u0000-\u001f\u007f ]/g, '');
  // Relative paths, anchors, query strings, and bare fragments are always fine.
  if (stripped === '' || /^[\/#.?]/.test(stripped)) return v;
  const scheme = stripped.match(/^[a-z][a-z0-9+.-]*:/i);
  if (!scheme) return v; // no scheme at all (e.g. "page.html") — relative, allow
  return /^(https?|mailto|tel):$/i.test(scheme[0]) ? v : '#';
}

function injectStyles() {
  // How a section the editor adds looks on a site with no styles of its own for
  // it (the visitor's script carries the same rules). First in the head, so
  // any rule of the site's own comes later.
  const added = document.createElement('style');
  added.setAttribute('data-kiln', '1');
  added.textContent = ADDED_CSS;
  document.head.insertBefore(added, document.head.firstChild);
  const style = document.createElement('style');
  // Marked so block previews can collect the SITE's styles without dragging
  // Kiln's own chrome CSS into the preview iframes.
  style.setAttribute('data-kiln', '1');
  style.textContent = `
/* The editor's dark surfaces (menu, toolbars, search, bars, the line of words)
   are all this color. It was see-through enough to need the blur behind it:
   where a browser does not draw the blur, the page's own words showed sharply
   through a menu. It is solid enough to read on its own now, and the blur,
   where it is drawn, only softens the little that is left. */
:root{--kiln-bg:rgba(16,16,25,.985);--kiln-accent:#6366f1;--kiln-accent-h:#4f46e5;--kiln-ok:#34d399;
  --kiln-warn:#fbbf24;--kiln-err:#f87171;--kiln-font:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif}
#kiln-fab-wrap{position:fixed;bottom:20px;right:20px;z-index:999999;font-family:var(--kiln-font)}
/* Undo / Redo / Publish: one row above the pencil, right-aligned to it. An
   absolute box inside the 48px wrapper would shrink to its narrowest, so it is
   sized to its content. placeQuickRow() flips it when the pencil has been
   dragged to an edge that leaves the row no room. */
#kiln-quick{position:absolute;right:0;bottom:58px;display:flex;align-items:center;justify-content:flex-end;gap:6px;width:max-content}
.kiln-flip-x #kiln-quick{right:auto;left:0}
.kiln-flip-y #kiln-quick{bottom:auto;top:58px}
/* The open menu has Publish as its first item; the row would only sit on it. */
.kiln-menu-open #kiln-quick{display:none}
#kiln-fab-wrap #kiln-undo-wrap{display:flex;flex-direction:row;gap:6px}
#kiln-fab-wrap #kiln-undo-wrap[hidden]{display:none!important}
#kiln-publish-quick{height:36px;padding:0 18px;border-radius:999px;border:none;cursor:pointer;background:var(--kiln-accent);
  color:#fff;box-shadow:0 3px 12px rgba(79,70,229,.45);font:600 13.5px var(--kiln-font);white-space:nowrap;transition:background .13s}
#kiln-publish-quick:hover:not(:disabled){background:var(--kiln-accent-h)}
#kiln-publish-quick:disabled{opacity:.55;cursor:default}
#kiln-publish-quick[hidden]{display:none!important}
/* The menu's own Publish, for someone who cannot publish or suggest here: the
   item's display above would otherwise beat the hidden attribute. */
#kiln-publish[hidden]{display:none!important}
#kiln-fab:focus-visible,#kiln-publish-quick:focus-visible,#kiln-fab-wrap #kiln-undo-wrap button:focus-visible{
  outline:2px solid #fff;outline-offset:2px;box-shadow:0 0 0 5px var(--kiln-accent)}
#kiln-fab-wrap #kiln-undo-wrap button{height:32px;padding:0 13px;border-radius:999px;border:none;cursor:pointer;
  background:#fff;color:#374151;box-shadow:0 3px 12px rgba(0,0,0,.18);display:inline-flex;align-items:center;gap:6px;
  font:600 12.5px var(--kiln-font);white-space:nowrap;transition:all .13s}
#kiln-fab-wrap #kiln-undo-wrap button:hover:not(:disabled){background:#eef2ff;color:var(--kiln-accent)}
/* Solid, not see-through: the row floats over the page, and a faded pill let
   whatever was under it show through the label. */
#kiln-fab-wrap #kiln-undo-wrap button:disabled{color:#c7c9d4;cursor:default;box-shadow:0 3px 12px rgba(0,0,0,.1)}
#kiln-topbar #kiln-undo-wrap{display:inline-flex;gap:4px}
#kiln-topbar #kiln-undo-wrap[hidden]{display:none!important}
#kiln-topbar #kiln-undo-wrap button:disabled{opacity:.35}
#kiln-fab{position:relative;width:48px;height:48px;border-radius:50%;border:none;cursor:grab;
  background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;display:flex;align-items:center;
  justify-content:center;box-shadow:0 6px 24px rgba(79,70,229,.45),0 2px 6px rgba(0,0,0,.2);
  transition:transform .15s,box-shadow .15s;touch-action:none}
#kiln-fab:hover{transform:scale(1.07);box-shadow:0 8px 30px rgba(79,70,229,.55)}
#kiln-fab:active{cursor:grabbing}
#kiln-fab-badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;
  background:var(--kiln-warn);color:#1c1300;font-size:11px;font-weight:700;display:flex;
  align-items:center;justify-content:center;padding:0 5px;box-shadow:0 1px 4px rgba(0,0,0,.3)}
#kiln-fab-badge[hidden]{display:none!important}
#kiln-fab-dot{position:absolute;top:-2px;left:-2px;width:13px;height:13px;border-radius:50%;box-sizing:border-box;
  background:var(--kiln-warn,#f59e0b);border:2px solid #fff;pointer-events:none}
#kiln-fab-dot[hidden]{display:none!important}
#kiln-mysuggestions[hidden]{display:none!important}
#kiln-fab-menu[hidden]{display:none!important}
#kiln-fab-menu{position:absolute;width:230px;background:var(--kiln-bg);-webkit-backdrop-filter:blur(16px);
  backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.09);border-radius:16px;padding:8px 8px 0;
  box-shadow:0 18px 50px rgba(0,0,0,.4);display:flex;flex-direction:column;gap:3px;
  /* a full menu is taller than a small laptop's screen: it scrolls inside itself, never off the screen */
  max-height:calc(100vh - 16px);overflow-y:auto;box-sizing:border-box;overscroll-behavior:contain;scroll-padding-bottom:48px}
.kiln-fab-head{display:flex;align-items:center;gap:8px;padding:6px 10px 8px}
.kiln-brand{font-weight:700;letter-spacing:.02em;font-size:14px;
  background:linear-gradient(135deg,#a5b4fc,#818cf8);-webkit-background-clip:text;background-clip:text;color:transparent}
.kiln-user{color:#9ca3af;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kiln-fab-item{display:block;width:100%;text-align:left;background:none;border:none;color:#d6d8e1;
  padding:9px 10px;border-radius:9px;cursor:pointer;font-size:13px;font-family:var(--kiln-font);transition:background .12s}
/* A menu item marked hidden is not drawn. Without this the display set just above won over the attribute. */
.kiln-fab-item[hidden]{display:none!important}
.kiln-fab-item:hover{background:rgba(255,255,255,.08);color:#fff}
.kiln-fab-item:focus-visible,.kiln-fab-foot button:focus-visible{outline:2px solid var(--kiln-accent);outline-offset:-2px;color:#fff}
.kiln-fab-group{display:flex;flex-direction:column;gap:2px;border-top:1px solid rgba(255,255,255,.07);margin-top:4px;padding-top:5px}
.kiln-fab-group[hidden]{display:none}
.kiln-fab-label{font:600 9.5px var(--kiln-font);letter-spacing:.09em;text-transform:uppercase;color:#9ca3af;padding:2px 10px 4px}
.kiln-fab-danger{color:#f9a8a8}
.kiln-fab-danger:hover{background:rgba(248,113,113,.16);color:#fff}
.kiln-fab-primary{background:var(--kiln-accent);color:#fff;font-weight:600;text-align:center}
.kiln-fab-primary:hover{background:var(--kiln-accent-h);color:#fff}
.kiln-fab-primary:disabled{opacity:.4;cursor:default;background:rgba(255,255,255,.08);color:#9ca3af;font-weight:500}
.kiln-fab-foot{display:flex;justify-content:space-between;border-top:1px solid rgba(255,255,255,.08);
  margin:4px -8px 0;padding:6px 8px 8px;
  /* stays in sight while a long menu scrolls: the way out is never below the
     fold. The menu has no padding under it (the foot carries it), so no item
     shows through a strip beneath the foot. */
  position:sticky;bottom:0;background:rgb(20,20,31);border-radius:0 0 16px 16px}
.kiln-fab-foot button{background:none;border:none;color:#8b8e9c;font-size:11.5px;cursor:pointer;
  padding:5px 8px;border-radius:7px;font-family:var(--kiln-font)}
.kiln-fab-foot button:hover{color:#fff;background:rgba(255,255,255,.07)}
.kiln-status{position:absolute;right:56px;top:50%;transform:translateY(-50%);box-sizing:border-box;
  background:var(--kiln-bg);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);
  color:#d6d8e1;font-size:12px;line-height:1.4;padding:8px 13px;border-radius:11px;border:1px solid rgba(255,255,255,.09);
  box-shadow:0 6px 22px rgba(0,0,0,.3);width:max-content;max-width:min(460px,70vw)}
.kiln-flip-x .kiln-status{right:auto;left:56px}
.kiln-status{display:flex;align-items:center;gap:8px}
/* display:flex above would otherwise beat the hidden attribute, and the pill
   would never leave on a site whose own CSS does not reset [hidden]. */
.kiln-status[hidden]{display:none!important}
.kiln-status--saving{color:var(--kiln-warn)}
.kiln-spin{flex:none;width:13px;height:13px;border-radius:50%;border:2px solid rgba(251,191,36,.3);
  border-top-color:var(--kiln-warn);animation:kilnspin .7s linear infinite}
@keyframes kilnspin{to{transform:rotate(360deg)}}
.kiln-status--saved{color:var(--kiln-ok)}
.kiln-status--error{color:var(--kiln-err)}
.kiln-status-link{color:inherit;font-weight:600;text-decoration:underline;text-underline-offset:2px}
.kiln-status-link:hover{opacity:.85}
/* "Published. Undo": the one status line with something to press. */
.kiln-status--act{padding:6px 6px 6px 14px;gap:12px;font-size:13px;font-weight:600;color:#fff}
.kiln-status-act{flex:none;background:#fff;color:#1c1c28;border:none;border-radius:8px;padding:6px 14px;
  font:700 12.5px var(--kiln-font);cursor:pointer}
.kiln-status-act:hover,.kiln-status-act:focus-visible{background:#e0e7ff;outline:2px solid var(--kiln-accent);outline-offset:1px}
.kiln-btn-publish{background:var(--kiln-accent);color:#fff;border:none;padding:7px 16px;border-radius:9px;
  cursor:pointer;font-size:13px;font-weight:600;font-family:var(--kiln-font);transition:background .15s,transform .1s}
.kiln-btn-publish:hover:not(:disabled){background:var(--kiln-accent-h);transform:translateY(-1px)}
.kiln-btn-publish:disabled{opacity:.35;cursor:default}
.kiln-btn-ghost{background:rgba(255,255,255,.06);color:#c7c9d4;border:1px solid rgba(255,255,255,.1);
  padding:6px 12px;border-radius:9px;cursor:pointer;font-size:12.5px;font-family:var(--kiln-font);
  white-space:nowrap;transition:all .15s}
.kiln-btn-ghost:hover{color:#fff;background:rgba(255,255,255,.12)}
/* An editable part keeps the shape the site gave it: the outline follows the
   part's own corners, and nothing here sets a corner, a padding or a width.
   (It used to get border-radius:4px, which squared every round button and
   pill on a site, and padding while typing, which made a button shrink and a
   heading jump as an edit began.) */
.kiln-field{cursor:pointer;outline:2px dashed var(--kiln-rest,transparent);outline-offset:4px;transition:outline-color .15s}
.kiln-field:hover{outline-color:rgba(99,102,241,.75)}
/* When editing starts every field shows its outline for a moment, then settles
   back (revealFields). A touch screen has no hover to find them with, so there
   a faint outline stays. */
.kiln-reveal .kiln-field:not(.kiln-editing):not(.kiln-modified){animation:kilnreveal 2.1s ease-out both}
@keyframes kilnreveal{0%,70%{outline-color:rgba(99,102,241,.75)}100%{outline-color:var(--kiln-rest,transparent)}}
@media(hover:none){:root{--kiln-rest:rgba(99,102,241,.32)}}
@media(prefers-reduced-motion:reduce){
  .kiln-reveal .kiln-field:not(.kiln-editing):not(.kiln-modified){animation:none;transition:none;outline-color:rgba(99,102,241,.75)}
}
.kiln-field.kiln-editing{outline:2px solid var(--kiln-accent);cursor:text}
.kiln-field:focus-visible{outline:2px solid var(--kiln-accent);outline-offset:4px}
#kiln-toolbar button:focus-visible,#kiln-toolbar select:focus-visible,#kiln-toolbar input:focus-visible{outline:2px solid #a5b4fc;outline-offset:1px}
.kiln-field.kiln-modified{outline:2px solid var(--kiln-warn)}
img.kiln-field:hover,img.kiln-field[data-kiln-under]{outline-style:solid;filter:brightness(.9)}
img.kiln-field[data-kiln-under]{outline-color:rgba(99,102,241,.75)}
/* Inside its edge: an app's picture often fills a box that cuts off what is beside it. */
img.kiln-app-place{outline-offset:-3px}
.kiln-app-link.kiln-modified:not(.kiln-field){outline:2px solid var(--kiln-warn);outline-offset:4px}
/* Source-mode fields (data-kiln-source) ride the kiln-field affordances; a
   locked one (old worker / malformed ref / image type) reads as untouchable. */
.kiln-source-locked{cursor:not-allowed;outline:2px dashed transparent;outline-offset:4px;border-radius:4px;transition:outline-color .15s}
.kiln-source-locked:hover{outline-color:rgba(156,163,175,.85)}
.kiln-source-locked:focus-visible{outline-color:rgba(156,163,175,.95)}
/* A formatted text being edited: the parts kept as the file has them (a table, code, a component) take no typing, and look it. */
.kiln-source-rich.kiln-editing [data-kiln-keep^="b"]{cursor:not-allowed;outline:1px dashed rgba(156,163,175,.9);outline-offset:3px;border-radius:4px;user-select:none}
/* §12 build-failed banner: per-file one-click revert. */
#kiln-notices{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9999998;display:flex;flex-direction:column;
  align-items:center;gap:8px;box-sizing:border-box;max-width:92vw;pointer-events:none}
#kiln-notices>*{pointer-events:auto;flex:none;box-sizing:border-box}
#kiln-srcfail{display:flex;
  flex-direction:column;gap:8px;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#d6d8e1;font:13px/1.45 var(--kiln-font);padding:12px 16px;border-radius:13px;
  border:1px solid rgba(248,113,113,.5);box-shadow:0 12px 40px rgba(0,0,0,.4);max-width:min(560px,92vw)}
#kiln-srcfail strong{color:var(--kiln-err)}
.kiln-srcfail-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.kiln-srcfail-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;color:#fff}
#kiln-srcfail .kiln-btn-ghost{white-space:nowrap}
#kiln-srcfail-x{align-self:flex-end}
/* What a publish left out, and why: under the failed-build banner when both are up (they share #kiln-notices). */
#kiln-srcskip{display:flex;
  flex-direction:column;gap:8px;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#d6d8e1;font:13px/1.45 var(--kiln-font);padding:12px 16px;border-radius:13px;box-sizing:border-box;
  border:1px solid rgba(251,191,36,.5);box-shadow:0 12px 40px rgba(0,0,0,.4);width:max-content;max-width:min(560px,92vw);
  max-height:60vh;overflow-y:auto}
#kiln-srcskip strong{color:var(--kiln-warn)}
.kiln-srcskip-row{display:flex;flex-direction:column;gap:1px}
.kiln-srcskip-row .kiln-status-link{background:none;border:0;padding:0;font:600 13px/1.4 var(--kiln-font);color:#fff;text-align:left;cursor:pointer;text-decoration:underline}
#kiln-srcskip-x{align-self:flex-end}
.kiln-flash{animation:kilnflash 1.4s ease}
@keyframes kilnflash{0%{outline:3px solid var(--kiln-ok);outline-offset:6px}100%{outline:3px solid transparent;outline-offset:4px}}
#kiln-toolbar{position:absolute;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#fff;padding:7px 9px;border-radius:12px;display:flex;align-items:center;gap:6px;
  font-family:var(--kiln-font);font-size:12px;z-index:999999;border:1px solid rgba(255,255,255,.08);
  box-shadow:0 10px 32px rgba(0,0,0,.35);flex-wrap:wrap;max-width:92vw}
.kiln-tb-label{color:#8b8e9c;margin-right:2px;font-size:11px}
.kiln-tb-hint{color:#8b8e9c;font-size:11px;font-style:italic}
#kiln-toolbar{cursor:grab;touch-action:none}
#kiln-pickbar,#kiln-cmt-hint{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9999998;display:flex;
  align-items:center;gap:14px;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#d6d8e1;font:13px/1.45 var(--kiln-font);padding:10px 16px;border-radius:13px;
  border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 40px rgba(0,0,0,.4);max-width:92vw}
#kiln-pickbar strong{color:#fff}
#kiln-pickbar .kiln-pick-cancel{background:rgba(255,255,255,.14)}
#kiln-pickbar button:disabled{opacity:.6;cursor:default}
/* Advice about keys is for a keyboard: not shown on a screen that is touched. */
@media (hover:none){.kiln-keys-only{display:none!important}}
/* Help under a box in People & access: small, but not tiny, and dark enough to read. */
.kiln-p-hint{margin:-2px 0 8px!important;font-size:13px!important;line-height:1.45;color:#4b5563!important}
#kiln-pickbar kbd,#kiln-cmt-hint kbd{background:rgba(255,255,255,.12);border-radius:4px;padding:1px 5px;font-size:11px}
#kiln-pickbar button,#kiln-cmt-hint button{background:var(--kiln-accent);color:#fff;border:none;border-radius:8px;
  padding:6px 14px;font:600 12px var(--kiln-font);cursor:pointer;white-space:nowrap}
/* Restore-preview bar: in the column of bars (#kiln-notices); the page shows the
   older version behind it until Keep or Cancel. */
#kiln-previewbar{display:flex;
  align-items:center;gap:12px;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#d6d8e1;font:13px/1.45 var(--kiln-font);padding:10px 16px;border-radius:13px;
  border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 40px rgba(0,0,0,.4);max-width:92vw}
#kiln-previewbar strong{color:#fff}
#kiln-previewbar small{display:block;color:#9ca3af;font-size:11.5px}
#kiln-previewbar .kiln-btn-publish{white-space:nowrap}
.kiln-hist-row{flex-wrap:wrap}
.kiln-hist-more{display:flex;flex-direction:column;align-items:flex-start;margin-top:8px}
.kiln-hist-more .kiln-dim{margin-top:6px}
.kiln-sc-kind{border-top:1px solid #eceef1;padding:12px 0 4px}
.kiln-sc-kind h4.kiln-sc-head{margin:0 0 2px;font-size:14.5px;font-weight:650;color:#1f2937;text-transform:none;letter-spacing:0}
.kiln-sc-kind>.kiln-dim{margin:0 0 6px}
.kiln-sc-kind ul{margin:0;padding:0;list-style:none}
.kiln-sc-kind li{padding:7px 0;font-size:13.5px;color:#374151}
.kiln-sc-kind li + li{border-top:1px dashed #eceef1}
.kiln-sc-kind summary{cursor:pointer;color:#4b5563;font-size:12.5px;padding:6px 0}
.kiln-sc-what{display:block;overflow-wrap:anywhere}
.kiln-sc-pages{display:flex;flex-wrap:wrap;align-items:center;gap:2px 12px;margin-top:2px}
.kiln-sc-page{background:none;border:0;padding:4px 0;font:inherit;font-size:12.5px;color:#4b5563;text-decoration:underline;text-underline-offset:2px;cursor:pointer;overflow-wrap:anywhere;text-align:left}
.kiln-sc-page:hover{color:#111827}
.kiln-sc-fix{display:block;margin-top:6px;padding:6px 12px;border-radius:8px;font-size:12.5px;cursor:pointer}
.kiln-sc-fix:disabled{opacity:.5;cursor:default}
.kiln-sc-ok{display:block;margin-top:4px;color:#166534;font-size:13px}
.kiln-ws-day{flex-wrap:wrap}
.kiln-ws-day details{flex-basis:100%;margin-top:6px}
.kiln-ws-day summary{cursor:pointer;color:#4b5563;font-size:12.5px;padding:4px 0}
.kiln-ws-time{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;font-size:13px;color:#374151}
.kiln-ws-time span{min-width:0;overflow-wrap:anywhere}
.kiln-ws-when{margin:4px 0 8px}
.kiln-ws-what{margin:0 0 14px;padding:0;list-style:none}
.kiln-ws-what li{padding:9px 0;border-top:1px solid #eceef1;font-size:14px;color:#1f2937}
.kiln-ws-what small{display:block;margin-top:3px;font-size:12.5px;color:#6b7280;overflow-wrap:anywhere}
.kiln-hist-acts{display:flex;gap:6px;flex:none}
.kiln-hist-acts .kiln-btn-ghost,.kiln-ws-time .kiln-btn-ghost,.kiln-cmt-thread .kiln-btn-ghost{font-size:11.5px;padding:5px 10px;white-space:nowrap}
/* Ghost buttons are styled for the dark menu — inside white modals (history
   rows) they were almost invisible. Give them real contrast there. */
.kiln-modal-body :is(.kiln-inv-row,.kiln-hist-acts,.kiln-hist-more,.kiln-sc-kind,.kiln-look-acts) .kiln-btn-ghost,.kiln-cmt-thread .kiln-btn-ghost{
  color:#1f2937;background:#f3f4f6;border:1px solid #cfd4db;font-weight:600}
.kiln-modal-body :is(.kiln-inv-row,.kiln-hist-acts,.kiln-hist-more,.kiln-sc-kind,.kiln-look-acts) .kiln-btn-ghost:hover:not(:disabled),.kiln-cmt-thread .kiln-btn-ghost:hover{
  color:#fff;background:var(--kiln-accent);border-color:var(--kiln-accent)}
.kiln-hist-live{color:#047857;font-weight:700}
.kiln-pick-hover{outline:2px dashed #34d399!important;outline-offset:3px;cursor:copy!important}
.kiln-spot-hover{outline:2px dashed var(--kiln-accent)!important;outline-offset:4px;cursor:copy!important;position:relative}
.kiln-spot-hover::after{content:"new section goes here ↓";position:absolute;left:50%;bottom:-14px;transform:translateX(-50%);
  z-index:999999;background:var(--kiln-accent);color:#fff;font:600 12px var(--kiln-font);padding:4px 12px;border-radius:999px;white-space:nowrap}
.kiln-pick-hover[data-cms],.kiln-pick-hover[data-cms-repeat],.kiln-pick-hover[data-cms-menu]{outline-color:#f87171!important;cursor:not-allowed!important}
.kiln-img-handle{position:absolute;width:22px;height:22px;border-radius:50%;background:var(--kiln-accent);
  border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:nwse-resize;z-index:9999998;touch-action:none}
.kiln-img-handle::after{content:"";position:absolute;inset:5px;border-right:2px solid #fff;border-bottom:2px solid #fff;
  border-radius:0 0 2px 0}
.kiln-img-handle-on{transform:scale(1.15)}
#kiln-imgpop{position:absolute;background:var(--kiln-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);
  color:#fff;padding:6px 8px;border-radius:11px;display:flex;align-items:center;gap:5px;
  font-family:var(--kiln-font);font-size:12px;z-index:9999999;border:1px solid rgba(255,255,255,.08);
  box-shadow:0 10px 32px rgba(0,0,0,.35)}
#kiln-toolbar.kiln-tb-dragging{cursor:grabbing;opacity:.92}
.kiln-tb-grip{color:#6b7280;font-size:13px;line-height:1;padding:2px 1px;cursor:grab;user-select:none}
#kiln-toolbar.kiln-tb-dragging .kiln-tb-grip{cursor:grabbing}
/* One width, not two: Safari makes the toolbar as wide as its width says, not its flex, and the last button fell to a second row. */
.kiln-tb-gap{flex:none;width:2px;height:18px;background:rgba(255,255,255,.12)}
.kiln-tb-fmt{background:rgba(255,255,255,.08);color:#e7e7ee;border:none;min-width:27px;height:26px;
  border-radius:7px;cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;
  padding:0 6px;font-family:var(--kiln-font);transition:background .12s}
.kiln-tb-fmt:hover{background:rgba(99,102,241,.55)}
.kiln-tb-fmt[aria-disabled="true"]{opacity:.5}
.kiln-tb-fmt[aria-disabled="true"]:hover{background:rgba(255,255,255,.08)}
.kiln-tb-clear,.kiln-tb-attach{font-size:11.5px}
.kiln-href-input{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);color:#fff;
  border-radius:7px;padding:5px 8px;font-size:12px;width:190px;font-family:var(--kiln-font)}
.kiln-href-input::placeholder{color:#6b7280}
.kiln-tb-save{background:var(--kiln-accent);color:#fff;border:none;padding:5px 12px;border-radius:7px;
  cursor:pointer;font-size:12px;font-weight:600;font-family:var(--kiln-font)}
.kiln-tb-save:hover{background:var(--kiln-accent-h)}
.kiln-tb-cancel{background:transparent;color:#8b8e9c;border:none;padding:5px 8px;cursor:pointer;
  font-size:12px;font-family:var(--kiln-font)}
.kiln-tb-cancel:hover{color:#fff}
.kiln-style-select{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);color:#fff;
  border-radius:7px;padding:4px 5px;font-size:12px;max-width:120px;font-family:var(--kiln-font)}
.kiln-style-select option,.kiln-style-select optgroup{color:#1c1c28}
#kiln-modal{position:fixed;inset:0;background:rgba(10,10,18,.45);-webkit-backdrop-filter:blur(6px);
  backdrop-filter:blur(6px);z-index:9999999;display:flex;align-items:flex-start;justify-content:center;
  padding-top:9vh;font-family:var(--kiln-font)}
.kiln-modal-card{position:relative;background:#fff;color:#1c1c28;border-radius:18px;max-width:500px;width:92%;
  box-shadow:0 24px 80px rgba(0,0,0,.3);max-height:86vh;overflow:hidden;display:flex;flex-direction:column}
/* The X lives on the (non-scrolling) card, so it stays pinned in the corner while
   the body scrolls underneath — previously it sat in the scroll area and vanished. */
.kiln-modal-x{position:absolute;top:12px;right:12px;z-index:3;width:30px;height:30px;border-radius:50%;
  border:none;background:#eceef1;color:#4b5563;font-size:14px;cursor:pointer;display:flex;align-items:center;
  justify-content:center;transition:all .13s;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.kiln-modal-x:hover{background:#dfe2e6;color:#111}
@media (pointer:coarse){.kiln-modal-x{top:8px;right:8px;width:44px;height:44px;font-size:16px}}
.kiln-modal-body{padding:24px;overflow-y:auto;overflow-x:hidden;flex:1 1 auto;min-height:0}
.kiln-modal-body h3{margin:0 0 14px;font-size:17px;font-weight:700;letter-spacing:-.01em;padding-right:34px}
.kiln-tabs{display:flex;gap:6px;margin:0 0 14px;border-bottom:1.5px solid #eef0f3}
.kiln-tab{background:none;border:none;border-bottom:2px solid transparent;margin-bottom:-1.5px;color:#6b7280;
  font:600 13px var(--kiln-font);padding:7px 10px;cursor:pointer}
.kiln-tab:hover{color:#111}
.kiln-tab-on{color:var(--kiln-accent);border-bottom-color:var(--kiln-accent)}
.kiln-hist-prev{color:#374151;font-size:13px}
.kiln-modal-body h4{margin:16px 0 8px;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:#6b7280}
.kiln-modal-body label{display:block;font-size:13px;color:#4b5563;margin-bottom:10px}
.kiln-modal-body label[hidden]{display:none}
.kiln-modal-body input[type=text],.kiln-modal-body input[type=email],.kiln-modal-body input[type=number]{
  width:100%;box-sizing:border-box;padding:10px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:14px;margin-top:4px;
  font-family:var(--kiln-font);transition:border-color .15s;outline:none}
.kiln-modal-body input:focus{border-color:var(--kiln-accent)}
.kiln-modal-body textarea,.kiln-modal-body input[type=date],.kiln-modal-body input[type=datetime-local],.kiln-modal-body select{
  width:100%;box-sizing:border-box;padding:10px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:14px;margin-top:4px;
  font-family:var(--kiln-font);outline:none;background:#fff;color:#1c1c28}
.kiln-modal-body textarea{resize:vertical;line-height:1.45}
.kiln-modal-body textarea:focus,.kiln-modal-body select:focus{border-color:var(--kiln-accent)}
.kiln-entry-acts .kiln-btn-ghost,.kiln-sp-pic .kiln-btn-ghost{color:#1c1c28;border:1.5px solid #e5e7eb;background:#f9fafb;border-radius:10px;padding:8px 14px;font:600 13px var(--kiln-font)}
.kiln-entry-acts .kiln-btn-ghost:hover,.kiln-sp-pic .kiln-btn-ghost:hover{background:#f3f4f6;border-color:#d1d5db}
.kiln-2col{display:grid;grid-template-columns:1.4fr 1fr;gap:10px}
@media(max-width:480px){.kiln-2col{grid-template-columns:1fr}
  .kiln-tb-fmt{min-width:34px;height:34px}
  #kiln-toolbar .kiln-href-input{width:100%}
  .kiln-item-ctl button{width:34px;height:34px}}
.kiln-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.kiln-modal-actions.kiln-acts-grid{flex-wrap:wrap}
.kiln-modal-actions .kiln-btn-ghost{color:#4b5563;border-color:#e5e7eb;background:#f9fafb}
.kiln-modal-actions .kiln-btn-ghost:hover{color:#111;background:#f3f4f6}
.kiln-roles{display:flex;flex-direction:column;gap:8px;margin:10px 0}
.kiln-form-row{border:1.5px solid #e5e7eb;border-radius:12px;padding:6px 12px 10px;margin:10px 0}
.kiln-form-row legend{font-size:12px;padding:0 4px}
.kiln-form-panel label.kiln-form-req{display:flex;align-items:center;gap:8px}
.kiln-form-acts{display:flex;justify-content:flex-start;gap:6px}
.kiln-form-acts .kiln-btn-ghost,.kiln-form-panel #kiln-form-addfield{color:#1c1c28;border:1.5px solid #e5e7eb;background:#f9fafb;
  border-radius:10px;padding:6px 12px;font:600 13px var(--kiln-font);cursor:pointer}
.kiln-form-acts .kiln-btn-ghost:hover,.kiln-form-panel #kiln-form-addfield:hover{background:#f3f4f6;border-color:#d1d5db}
.kiln-form-acts .kiln-btn-ghost:disabled{opacity:.4;cursor:default}
.kiln-form-problem{color:#b42318;font-size:13px;font-weight:600;margin:12px 0 0}
.kiln-form-panel .kiln-modal-actions{flex-wrap:wrap}
#kiln-form-remove{margin-right:auto}
/* A second set of choices under the same heading says what it is about, so two selected options do not read as one list. */
.kiln-roles-label{margin:14px 2px -4px;font-size:12.5px;font-weight:600;color:#6b7280}
.kiln-role{display:flex;gap:10px;align-items:flex-start;border:1.5px solid #e5e7eb;border-radius:12px;
  padding:11px;cursor:pointer;transition:all .15s}
.kiln-role:has(input:checked){border-color:var(--kiln-accent);background:#eef2ff}
.kiln-role small{color:#4b5563;line-height:1.45}
.kiln-summary{cursor:pointer;font-size:13px;color:#6b7280;padding:4px 0;font-weight:600}
.kiln-linkrow{display:flex;gap:8px;margin-top:8px}
${ADDRESS_CSS}
.kiln-linkrow input{flex:1;font-size:12px;color:#374151}
.kiln-linkrow .kiln-btn-ghost{color:#1c1c28;border:1.5px solid #e5e7eb;background:#f9fafb;border-radius:10px;margin-top:4px;flex:none}
.kiln-inv-ok{font-size:13px;color:#047857;margin-top:12px}
.kiln-hr{border:none;border-top:1px solid #f3f4f6;margin:18px 0 10px}
/* A clearly-clickable "pick from a list" button — the ghost style was too muted to read as an action. */
.kiln-btn-pick{display:inline-flex;align-items:center;gap:5px;margin-left:6px;padding:4px 11px;font:600 12px var(--kiln-font);
  color:var(--kiln-accent);background:#eef2ff;border:1.5px solid var(--kiln-accent);border-radius:8px;cursor:pointer;
  vertical-align:middle;transition:all .13s}
.kiln-btn-pick:hover{background:var(--kiln-accent);color:#fff}
.kiln-btn-pick[aria-expanded=true]{background:var(--kiln-accent);color:#fff}
/* Picker checklists sit INSIDE the scrolling modal body — no inner scroll (that made
   the dreaded scroll-within-a-scroll); the whole modal scrolls as one surface. */
.kiln-pick-box{margin:0 0 10px;border:1.5px solid #eef0f3;border-radius:10px;padding:4px 10px}
.kiln-pick-box .kiln-pick-group{font:700 11px var(--kiln-font);text-transform:uppercase;letter-spacing:.05em;
  color:#6b7280;margin:9px 0 3px;padding-top:8px;border-top:1px solid #f3f4f6}
.kiln-pick-box .kiln-pick-group:first-child{border-top:none;padding-top:2px;margin-top:4px}
.kiln-inv-list{display:flex;flex-direction:column;gap:6px}
.kiln-inv-row{display:flex;justify-content:space-between;align-items:center;border:1.5px solid #f3f4f6;
  border-radius:10px;padding:9px 12px;font-size:13px;gap:8px}
.kiln-inv-row small{color:#6b7280;display:block;margin-top:1px}
.kiln-fr-rule{margin:6px 0 0;font-size:12.5px}
.kiln-fr-places{margin:2px 0 10px 10px;font-size:12.5px;line-height:1.5;color:#4b5563;overflow-wrap:anywhere}
.kiln-fr-place{margin:4px 0 6px}
.kiln-fr-places small{color:#6b7280;display:block}
.kiln-fr-place span{display:inline-block;min-width:38px;color:#6b7280}
.kiln-fr-place mark{background:#fef3c7;color:#111827;border-radius:3px;padding:0 2px}
.kiln-dim{color:#6b7280;font-size:12px;margin-top:10px;line-height:1.5}
.kiln-modal-body label.kiln-np-check{display:flex;gap:8px;align-items:center;font-weight:normal;cursor:pointer}
.kiln-np-check input{margin:0;flex:none}
#kiln-np-own[hidden],#kiln-np-own [hidden]{display:none!important}
.kiln-np-step{font-size:13px;color:#4b5563;min-height:20px;line-height:1.5}
/* The saved-draft dialog's status line comes after its buttons: with nothing to say it was a blank band under them. */
#kiln-dr-status:empty{display:none}
/* Suggestions: the review queue + the little open-count badge on its button. */
#kiln-sug-badge{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;
  border-radius:9px;background:var(--kiln-warn);color:#1c1300;font-size:10.5px;font-weight:700;
  padding:0 5px;margin-left:5px;vertical-align:1px}
#kiln-sug-badge[hidden]{display:none!important}
/* A suggestion's own words never push its buttons out of the panel, however long a word in them is; where both do not fit side by side the buttons go under them. */
.kiln-sug-item>.kiln-inv-row{flex-wrap:wrap}
.kiln-sug-item>.kiln-inv-row>span:first-child{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}
.kiln-sug-item{border:1.5px solid #f3f4f6;border-radius:10px;padding:2px 4px}
.kiln-sug-item .kiln-inv-row{border:none;padding:7px 8px}
.kiln-sug-actions{display:flex;gap:6px;align-items:center;flex:none}
.kiln-sug-actions .kiln-btn-publish{padding:6px 12px;font-size:12px}
.kiln-sug-err{color:#b91c1c;font-size:12px;margin:0 8px 8px;line-height:1.45}
.kiln-sug-diff{margin:0 8px 10px;border-top:1px solid #f3f4f6;padding-top:8px;font-size:12.5px;color:#374151}
.kiln-sug-cols{display:grid;grid-template-columns:110px 1fr 1fr;gap:4px 10px;padding:4px 0;align-items:baseline}
.kiln-sug-cols>span{overflow-wrap:anywhere}
.kiln-sug-colhead{font:700 10.5px var(--kiln-font);text-transform:uppercase;letter-spacing:.05em;color:#6b7280}
.kiln-sug-before{color:#6b7280;text-decoration:line-through;text-decoration-color:#fca5a5}
.kiln-sug-after{color:#065f46}
.kiln-sug-cols-4{grid-template-columns:90px 1fr 1fr 1fr}
.kiln-sug-was{color:#6b7280}
@media (max-width:560px){.kiln-sug-cols-4{grid-template-columns:1fr;gap:2px}.kiln-sug-cols-4.kiln-sug-colhead{display:none}
.kiln-sug-cols-4>span[data-col]::before{content:attr(data-col) ': ';font-weight:600}}
.kiln-sug-decided{margin-top:12px}
.kiln-sug-decided summary{cursor:pointer;font-size:12.5px;color:#6b7280;margin-bottom:6px}
.kiln-sug-decided .kiln-inv-row{margin-top:6px}
.kiln-sug-preview-link{word-break:break-all;font-size:13.5px;color:var(--kiln-accent)}
/* Theme panel: token rows grouped by kind. Value inputs stay compact — the
   global 100%-width modal input rule is overridden here. */
.kiln-th-src,.kiln-th-hint{font-size:11px;color:#6b7280;margin:2px 2px 4px;line-height:1.45}
.kiln-th-row{display:flex;align-items:center;gap:10px;padding:6px 2px;border-bottom:1px solid #f3f4f6}
.kiln-th-name,.kiln-th-fixed{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kiln-th-name{flex:1;min-width:0;font:600 13px var(--kiln-font);color:#374151}
.kiln-th-raw{display:block;font:400 10.5px ui-monospace,Menlo,monospace;color:#6b7280;overflow:hidden;text-overflow:ellipsis}
.kiln-th-swatch{flex:none;width:26px;height:26px;border-radius:8px;border:1px solid rgba(0,0,0,.14)}
.kiln-th-row input,.kiln-th-select{margin:0;border:1.5px solid #e5e7eb;border-radius:8px;background:#fff}
.kiln-th-row input[type=color]{flex:none;width:46px;height:30px;padding:1px 2px;cursor:pointer}
.kiln-th-row input[type=text]{flex:0 1 180px;width:180px;padding:7px 9px;font-size:12.5px;font-family:ui-monospace,Menlo,monospace}
.kiln-th-select{flex:0 1 220px;max-width:220px;padding:7px 8px;font:12.5px var(--kiln-font);color:#1c1c28}
.kiln-th-fixed{flex:0 1 auto;max-width:230px;font:12.5px var(--kiln-font);color:#6b7280}
.kiln-th-what{margin:12px 2px 0;font:13px/1.45 var(--kiln-font);color:#374151}
.kiln-th-what:empty{display:none}
.kiln-th-example{background:#f6f7f9;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;font:12px/1.6 ui-monospace,Menlo,monospace;overflow-x:auto}
.kiln-repeat-item{position:relative}
/* The control bar stays INSIDE its block: on a narrow card (a two-column grid
   on a phone, a small gallery thumbnail) it wraps onto a second row instead of
   hanging out over the neighbouring block or off the edge of the screen. */
.kiln-item-ctl{position:absolute;top:8px;right:8px;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:5px;
  max-width:calc(100% - 16px);z-index:9999;opacity:0;transition:opacity .15s}
.kiln-repeat-item:hover>.kiln-item-ctl{opacity:1}
.kiln-row-editing .kiln-item-ctl{opacity:0!important;pointer-events:none}
/* Under a bar the site keeps at the top of the screen: neither seen nor pressed. */
.kiln-under-bar{visibility:hidden!important;pointer-events:none!important}
/* Table rows keep their controls in a dedicated end-of-row cell (a floating
   overlay would cover the last column's text while typing). */
.kiln-ctl-cell{width:1%;white-space:nowrap;vertical-align:middle;background:none!important;border:none!important;padding:2px 4px!important}
.kiln-ctl-cell .kiln-item-ctl{position:static;display:flex;flex-wrap:nowrap;max-width:none;opacity:0}
.kiln-repeat-item:hover .kiln-ctl-cell .kiln-item-ctl{opacity:1}
/* An empty field being edited must still show a caret and accept clicks. */
.kiln-field.kiln-blank>p::before{content:"${WRITE_HERE}";float:left;height:0;pointer-events:none;font-style:italic}
.kiln-editing:empty{min-width:70px;min-height:1.15em;display:inline-block}
td.kiln-editing:empty,th.kiln-editing:empty{display:table-cell}
.kiln-editing{caret-color:var(--kiln-accent)}
/* Touch devices have no hover: keep block controls permanently visible so
   move/duplicate/tag/remove (and the only reorder path on a phone) are reachable. */
@media(hover:none){.kiln-item-ctl,.kiln-ctl-cell .kiln-item-ctl{opacity:1}}
.kiln-item-ctl button{background:var(--kiln-bg);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);
  color:#fff;border:1px solid rgba(255,255,255,.1);width:27px;height:27px;border-radius:8px;
  cursor:pointer;font-size:13px;box-shadow:0 4px 12px rgba(0,0,0,.25);transition:background .12s}
.kiln-item-ctl button:hover{background:var(--kiln-accent)}
.kiln-ctl-more{display:none}
.kiln-repeat-add{display:block;margin:10px auto 0;background:rgba(99,102,241,.08);color:var(--kiln-accent);
  border:1.5px dashed rgba(99,102,241,.5);border-radius:10px;padding:8px 18px;cursor:pointer;
  font-size:13px;font-weight:600;font-family:var(--kiln-font);transition:all .15s}
.kiln-repeat-add:hover{background:rgba(99,102,241,.16)}
/* An entry of a collection on a generated page: its own button, top right. */
.kiln-entry{position:relative}
.kiln-entry-ctl{position:absolute;top:6px;right:6px;z-index:9999;opacity:0;transition:opacity .15s;background:#1c1c28;color:#fff;
  border:none;border-radius:8px;padding:5px 10px;font:600 12px/1.2 var(--kiln-font);cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.25)}
.kiln-entry:hover>.kiln-entry-ctl,.kiln-entry-ctl:focus-visible{opacity:1}
.kiln-entry-ctl:hover{background:var(--kiln-accent)}
@media (hover:none){.kiln-entry-ctl{opacity:1}}
.kiln-entry-ctl.kiln-entry-ctl-before{position:static;display:inline-block;opacity:1;margin:6px 0}
.kiln-entry-removed{opacity:.45;filter:grayscale(1)}
.kiln-entry-add{display:block;margin:10px 0;background:rgba(99,102,241,.08);color:var(--kiln-accent);
  border:1.5px dashed rgba(99,102,241,.5);border-radius:10px;padding:8px 18px;cursor:pointer;
  font-size:13px;font-weight:600;font-family:var(--kiln-font)}
.kiln-entry-add:hover{background:rgba(99,102,241,.16)}
.kiln-entry-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 4px}
.kiln-entry-acts .kiln-btn-ghost.kiln-btn-danger{color:#b42318;border-color:#fecaca}
.kiln-check{display:flex;align-items:center;gap:8px;margin:10px 0}
.kiln-check input{width:auto;margin:0}
.kiln-pv-fields{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:8px 0 12px;font-size:13px}
.kiln-pv-fields dt{color:#6b7280}
.kiln-pv-fields dd{margin:0;overflow-wrap:anywhere}
.kiln-pv-text{max-height:260px;overflow:auto;white-space:pre-wrap;background:#f6f7f9;border-radius:10px;padding:10px 12px;font:12.5px/1.5 ui-monospace,Menlo,monospace}
.kiln-sp-pic{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0;flex-wrap:wrap}
/* Gallery thumbnail grid — mirrors features.js so EDITORS see thumbnails too
   (the visitor runtime stands down during editing sessions). */
.kiln-gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--kiln-thumb,180px),1fr));gap:10px}
.kiln-gallery-grid figure{margin:0}
.kiln-gallery-grid img{width:100%;height:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block}
.kiln-gallery-grid figcaption{font-size:.8em;opacity:.75;padding:4px 2px}
.kiln-gallery-grid .kiln-repeat-add,.kiln-gallery-grid .kiln-gallery-opts{align-self:center;aspect-ratio:auto}
.kiln-gallery-opts{font-size:12px!important;opacity:.85}
.kiln-filterbar-preview{display:flex;flex-wrap:wrap;gap:7px;align-items:center;margin:0 0 14px;
  padding:8px 10px;border:1.5px dashed rgba(99,102,241,.4);border-radius:11px;background:rgba(99,102,241,.05)}
.kiln-fp-label{font:600 10.5px var(--kiln-font);letter-spacing:.08em;text-transform:uppercase;color:var(--kiln-accent);margin-right:2px}
.kiln-fp-pill{border:1.5px solid rgba(99,102,241,.4);background:#fff;color:#4b5563;border-radius:999px;
  padding:4px 13px;font:500 12.5px var(--kiln-font);cursor:pointer;transition:all .13s}
.kiln-fp-pill:hover{border-color:var(--kiln-accent)}
.kiln-fp-pill.kiln-fp-on{background:var(--kiln-accent);color:#fff;border-color:var(--kiln-accent);font-weight:600}
.kiln-menu-row{display:flex;gap:6px;margin-bottom:6px;align-items:center}
.kiln-menu-row input{flex:1;padding:8px!important;margin:0!important}
.kiln-menu-row .kiln-menu-href{flex:1.2}
.kiln-menu-row button{background:#f9fafb;border:1.5px solid #e5e7eb;border-radius:8px;width:28px;height:34px;
  cursor:pointer;font-size:12px;transition:background .12s}
.kiln-menu-row button:hover{background:#eef2ff}
#kiln-topbar{position:fixed;top:0;left:0;right:0;height:46px;background:var(--kiln-bg);
  -webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);color:#e7e7ee;display:flex;
  align-items:center;gap:8px;padding:0 12px;z-index:99999;font-family:var(--kiln-font);
  font-size:13px;border-bottom:1px solid rgba(255,255,255,.07);overflow-x:auto}
#kiln-topbar .kiln-status{position:static;transform:none;box-shadow:none;border:none;background:none;width:auto;max-width:30vw;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* The bar scrolls sideways when it does not fit. With something to publish,
   Publish stays pinned at its right end instead of scrolling out of reach. */
#kiln-topbar #kiln-publish:not(:disabled){position:sticky;right:0;z-index:1;flex:none;box-shadow:0 0 0 7px rgb(16,16,25)}
.kiln-bar-spacer{flex:1}
body:has(#kiln-topbar){padding-top:46px!important}
.kiln-dragging{opacity:.45;outline:2px dashed var(--kiln-accent)!important}
#kiln-scope-note{position:fixed;left:16px;bottom:16px;z-index:999998;display:flex;align-items:center;gap:8px;
  background:var(--kiln-bg);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);color:#d6d8e1;
  font:12px/1.4 var(--kiln-font);padding:8px 13px;border-radius:11px;border:1px solid rgba(255,255,255,.14);
  box-shadow:0 6px 22px rgba(0,0,0,.3);max-width:74vw}
#kiln-presence{position:fixed;left:16px;bottom:16px;z-index:999998;display:flex;align-items:center;gap:8px;
  background:var(--kiln-bg);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);color:#fbbf24;
  font:12px/1.4 var(--kiln-font);padding:8px 13px;border-radius:11px;border:1px solid rgba(251,191,36,.35);
  box-shadow:0 6px 22px rgba(0,0,0,.3);max-width:74vw}
.kiln-presence-dot{width:8px;height:8px;border-radius:50%;background:#fbbf24;flex:none;
  animation:kilnpulse 2s ease-in-out infinite}
#kiln-online{display:inline-flex;align-items:center;gap:6px;margin-left:auto;background:rgba(52,211,153,.14);
  color:#34d399;border:1px solid rgba(52,211,153,.3);border-radius:999px;padding:3px 10px;font:600 11px var(--kiln-font);cursor:pointer}
#kiln-online:hover{background:rgba(52,211,153,.22)}
.kiln-online-dot{width:7px;height:7px;border-radius:50%;background:#34d399;animation:kilnpulse 2s ease-in-out infinite}
#kiln-topbar #kiln-online{margin-left:8px}
@keyframes kilnpulse{0%,100%{opacity:1}50%{opacity:.35}}
#kiln-menu-add{margin-top:4px;color:#4b5563;border-color:#e5e7eb;background:#f9fafb}
/* Named versions: inline naming form on a history row */
.kiln-nv-form{display:flex;gap:6px;align-items:center;flex:none}
.kiln-modal-body input.kiln-nv-input{width:170px;margin:0;padding:7px 9px;font-size:13px}
.kiln-nv-form .kiln-btn-ghost{font-size:11.5px;padding:5px 10px;white-space:nowrap}
/* Visual restore preview: current page beside the restored one, stacked when narrow */
.kiln-which{margin:10px 0 0}
.kiln-which strong{display:block;font:600 12px/1.4 var(--kiln-font);color:#555}
.kiln-which-text{margin-top:3px;padding:8px 10px;border:1px solid #ddd;border-radius:8px;background:#fafafa;color:#111;font:14px/1.45 var(--kiln-font);white-space:pre-wrap;overflow-wrap:anywhere;max-height:9.5em;overflow:auto}
.kiln-ask-which .kiln-which + .kiln-dim{margin-top:12px}
:is(.kiln-ask,#kiln-ws) .kiln-btn-risky{background:#c62828}
:is(.kiln-ask,#kiln-ws) .kiln-btn-risky:hover:not(:disabled){background:#a81f1f}
/* ⌘K palette — dark card matching the Kiln chrome, riding on the modal() shell. */
.kiln-palette-wrap .kiln-modal-card{background:var(--kiln-bg);-webkit-backdrop-filter:blur(16px);
  backdrop-filter:blur(16px);color:#e7e7ee;max-width:580px;border:1px solid rgba(255,255,255,.09)}
.kiln-palette-wrap .kiln-modal-x{display:none}
.kiln-palette-wrap .kiln-modal-body{padding:10px}
.kiln-pal-input{width:100%;box-sizing:border-box;background:rgba(255,255,255,.07);border:1.5px solid rgba(255,255,255,.14);
  color:#fff;border-radius:11px;padding:11px 14px;font:14px var(--kiln-font);outline:none}
.kiln-pal-input:focus{border-color:var(--kiln-accent)}
.kiln-pal-input::placeholder{color:#6b7280}
.kiln-pal-list{max-height:52vh;overflow-y:auto;margin-top:6px}
.kiln-pal-sec{font:600 9.5px var(--kiln-font);letter-spacing:.09em;text-transform:uppercase;color:#6b7280;
  padding:9px 10px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kiln-pal-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:none;border:none;
  color:#d6d8e1;padding:8px 10px;border-radius:9px;cursor:pointer;font:13px var(--kiln-font)}
.kiln-pal-item .kiln-pal-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.kiln-pal-item small{flex:1;text-align:right;color:#8b8e9c;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kiln-pal-item.kiln-pal-on{background:rgba(99,102,241,.32);color:#fff}
.kiln-pal-snip .kiln-pal-name{white-space:normal;font-size:12.5px;line-height:1.45}
.kiln-pal-hit{background:rgba(251,191,36,.4);color:#fff;border-radius:3px;padding:0 2px}
.kiln-pal-note{color:#8b8e9c;font:12.5px var(--kiln-font);padding:12px 10px 6px}
.kiln-pal-foot{color:#6b7280;font:11px var(--kiln-font);padding:8px 10px 2px;border-top:1px solid rgba(255,255,255,.07);margin-top:8px}
.kiln-pal-kbd{float:right;color:#9ca3af;font-size:10px;border:1px solid rgba(255,255,255,.16);border-radius:5px;padding:1px 5px;margin-top:1px}
/* Comments: pins on the page, thread popover, composer, panel rows */
#kiln-cmt-layer{position:fixed;inset:0;pointer-events:none;z-index:999998;font-family:var(--kiln-font)}
.kiln-cmt-pin,.kiln-cmt-num{border-radius:50% 50% 50% 4px;background:var(--kiln-accent);color:#fff;display:flex;align-items:center;justify-content:center;font:700 11px var(--kiln-font)}
.kiln-cmt-pin{position:absolute;transform:translate(-50%,-50%);width:24px;height:24px;border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.35);cursor:pointer;pointer-events:auto;padding:0;transition:transform .12s}
.kiln-cmt-pin:hover{transform:translate(-50%,-50%) scale(1.15)}
.kiln-cmt-ghost{opacity:.6;border-style:dashed;background:#8b5cf6}
.kiln-cmt-placing,.kiln-cmt-placing *{cursor:crosshair!important}
#kiln-cmt-pop,#kiln-cmt-composer{position:fixed;z-index:9999998;width:300px;max-width:92vw;background:#fff;color:#1c1c28;border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.35);padding:14px;font-family:var(--kiln-font)}
#kiln-cmt-pop{max-height:70vh;overflow-y:auto;padding-top:20px}
#kiln-cmt-composer textarea{width:100%;min-height:76px;padding:9px;border:1.5px solid #e5e7eb;border-radius:10px;font:13.5px/1.45 var(--kiln-font);resize:vertical;box-sizing:border-box}
#kiln-cmt-composer textarea:focus,.kiln-cmt-reply input[type=text]:focus{outline:none;border-color:var(--kiln-accent)}
.kiln-cmt-head small,.kiln-cmt-meta,.kiln-cmt-as{color:#4b5563;font-size:11.5px}
.kiln-cmt-as{display:block;margin:6px 0 2px}
.kiln-cmt-thread{border:1.5px solid #eef0f3;border-radius:12px;padding:12px;margin:0 0 10px;font-size:13px}
.kiln-cmt-done{opacity:.78;background:#fafbfc}
.kiln-cmt-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.kiln-cmt-num{flex:none;width:20px;height:20px}
.kiln-cmt-msg{margin:0 0 8px}
.kiln-cmt-meta{display:block;margin:8px 0 2px}
.kiln-cmt-text{white-space:pre-wrap;overflow-wrap:break-word;color:#1f2937;line-height:1.5}
.kiln-cmt-reply,.kiln-cmt-acts{display:flex;gap:6px;margin-top:8px}
.kiln-cmt-reply input[type=text]{flex:1;min-width:0;width:auto;margin:0;padding:7px 9px;border:1.5px solid #e5e7eb;border-radius:9px;font-size:12.5px}
.kiln-cmt-thread .kiln-cmt-del:hover{background:#ef4444;border-color:#ef4444}
.kiln-cmt-resolved summary{cursor:pointer;font:600 12px var(--kiln-font);color:#6b7280;margin:4px 0 8px}
#kiln-cmt-pop .kiln-cmt-thread{border:none;padding:0;margin:0}
#kiln-comments{position:relative}
#kiln-comments[data-badge]::after{content:attr(data-badge);position:absolute;top:50%;right:8px;transform:translateY(-50%);min-width:17px;height:17px;border-radius:9px;background:var(--kiln-warn);color:#1c1300;font:700 10.5px/17px var(--kiln-font);text-align:center;padding:0 4px}
/* Block library: hover dividers between sections, remove affordance, picker rows */
#kiln-blocks-layer{position:absolute;top:0;left:0;width:100%;height:0;pointer-events:none;z-index:999997;font-family:var(--kiln-font)}
.kiln-block-gap{position:absolute;height:24px;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;pointer-events:auto;opacity:0;transition:opacity .15s}
.kiln-block-gap:hover,.kiln-block-gap:focus-within{opacity:1}
/* Under the pencil, its Undo/Redo/Publish row or the demo banner: that strip is theirs. */
.kiln-block-gap.kiln-gap-yield{visibility:hidden;pointer-events:none}
.kiln-block-gap::before{content:"";position:absolute;left:8px;right:8px;top:50%;height:2px;margin-top:-1px;background:var(--kiln-accent);border-radius:2px;opacity:.85}
.kiln-block-gap button{position:relative;background:var(--kiln-accent);color:#fff;border:none;border-radius:999px;padding:4px 14px;font:600 12px var(--kiln-font);cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.28);white-space:nowrap}
.kiln-block-gap button:hover{background:var(--kiln-accent-h)}
.kiln-block-remove{position:absolute;pointer-events:auto;transform:translateX(-100%);background:var(--kiln-bg);color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:5px 12px;font:600 11.5px var(--kiln-font);cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.3)}
.kiln-block-remove:hover{background:#ef4444;border-color:#ef4444}
.kiln-blk-card{max-width:660px}
.kiln-blk-row{display:flex;align-items:center;gap:12px;border:1.5px solid #eef0f3;border-radius:12px;padding:10px;margin-bottom:10px}
.kiln-blk-prev{flex:none;width:230px;height:120px;overflow:hidden;border-radius:8px;background:#f3f4f6;position:relative}
.kiln-blk-prev iframe{border:0;position:absolute;top:0;left:0;transform-origin:0 0;pointer-events:none}
.kiln-blk-meta{flex:1;min-width:0;font-size:13px}
.kiln-blk-meta strong{display:block;color:#111827}
.kiln-blk-meta small{display:block;color:#6b7280;margin-top:2px;overflow:hidden;text-overflow:ellipsis}
.kiln-p-added{margin-top:12px;padding:12px;border-radius:10px;background:#ecfdf5;border:1px solid #a7f3d0}
.kiln-p-added p{margin:0 0 8px;font-size:13px;line-height:1.5;color:#065f46}
.kiln-p-added div{display:flex;gap:8px}
.kiln-p-added input{flex:1;min-width:0;margin:0}
.kiln-own-from{font:600 13px var(--kiln-font);color:#374151;margin:16px 0 8px}
.kiln-own-from:first-child{margin-top:4px}
.kiln-own{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.kiln-own-sec{display:flex;flex-direction:column;text-align:left;background:#fff;border:1.5px solid #e5e7eb;border-radius:12px;padding:8px 8px 10px;cursor:pointer;font:13px/1.4 var(--kiln-font);color:#111827;min-width:0}
.kiln-own-sec:hover,.kiln-own-sec:focus-visible{border-color:var(--kiln-accent);box-shadow:0 0 0 3px rgba(99,102,241,.16);outline:none}
.kiln-own-pic{display:block;width:100%;overflow:hidden;border-radius:7px;position:relative;margin-bottom:8px;box-shadow:0 0 0 1px rgba(17,24,39,.07)}
.kiln-own-pic iframe{border:0;position:absolute;top:0;left:0;max-width:none;transform-origin:0 0;pointer-events:none}
.kiln-own-sec strong,.kiln-own-sec small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.kiln-own-sec small{color:#6b7280;margin-top:1px}
@media(max-width:640px){.kiln-own{grid-template-columns:minmax(0,1fr)}}
@media(max-width:640px){.kiln-blk-row{flex-wrap:wrap}.kiln-blk-prev{width:100%}}
/* ─── Phone-first chrome ─────────────────────────────────────────────────────
   Same components reshaped for thumbs: bottom sheets, ≥40px targets, a
   keyboard-aware toolbar. Inert on desktop — the query is MOBILE_MQ, the same
   one isMobileEditor() answers, so CSS and the JS forks flip together. */
@media ${MOBILE_MQ}{
/* No double-tap zoom / tap delay on Kiln chrome. */
#kiln-fab-wrap,#kiln-fab,#kiln-topbar,#kiln-toolbar,#kiln-modal,#kiln-imgpop,#kiln-previewbar,#kiln-pickbar,
#kiln-cmt-pop,#kiln-cmt-composer,#kiln-cmt-hint,#kiln-ai-menu,
.kiln-item-ctl,.kiln-repeat-add,.kiln-block-gap,.kiln-block-remove,.kiln-img-handle{touch-action:manipulation}
/* 16px inputs, or iOS zooms the page when one focuses. [type=…] matches the
   base rules' specificity — a bare "input" here would lose to them. */
.kiln-modal-body input[type=text],.kiln-modal-body input[type=email],.kiln-modal-body input[type=number],
.kiln-modal-body select,.kiln-modal-body textarea,.kiln-pal-input,.kiln-href-input,
#kiln-cmt-composer textarea,.kiln-cmt-reply input[type=text]{font-size:16px}
/* FAB docks bottom-right (drag is off — see renderAdminBar). */
#kiln-fab-wrap{left:auto!important;top:auto!important;
  right:calc(14px + env(safe-area-inset-right,0px))!important;bottom:calc(16px + env(safe-area-inset-bottom,0px))!important}
#kiln-fab{width:56px;height:56px}
/* Room under the page while the editor is on it, so that its last line can be scrolled clear of the pencil and Publish
   and be touched. On html, not body: sites lay out their body, and hardly ever html. */
:root{padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
/* One row at the bottom, on the pencil's line: Undo and Redo as icons (their
   names are read out), then Publish, then the pencil. The row used to sit above
   the pencil, and the two rows covered the bottom of the page. */
#kiln-quick{bottom:6px;right:66px;flex-wrap:nowrap;gap:8px;max-width:calc(100vw - 94px - env(safe-area-inset-right,0px))}
#kiln-fab-wrap #kiln-undo-wrap{gap:8px}
#kiln-fab-wrap #kiln-undo-wrap button{height:44px;width:44px;padding:0;justify-content:center}
#kiln-fab-wrap #kiln-undo-wrap button svg{width:17px;height:17px}
#kiln-fab-wrap .kiln-q-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
/* A longer label ("Publish 2 edits on 2 pages") takes two lines rather than losing its end. */
#kiln-publish-quick{height:auto;min-height:44px;max-height:44px;padding:3px 16px;font-size:15px;line-height:1.15;min-width:0;overflow:hidden;white-space:normal;text-align:center}
/* A field's toolbar is docked across the bottom while you type: the pencil and
   its row step aside until it closes, so nothing sits on the toolbar. */
.kiln-tb-open #kiln-fab,.kiln-tb-open #kiln-quick{display:none}
/* FAB menu → bottom sheet; the 100vmax shadow is the scrim (tap = click-away). */
#kiln-fab-menu{position:fixed!important;left:0!important;right:0!important;bottom:0!important;top:auto!important;
  width:auto;max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;
  overscroll-behavior:contain;border-radius:20px 20px 0 0;border-bottom:none;
  padding:4px 14px calc(14px + env(safe-area-inset-bottom,0px));
  box-shadow:0 -12px 48px rgba(0,0,0,.45),0 0 0 100vmax rgba(10,10,18,.45)}
#kiln-fab-menu::before{content:"";flex:none;width:42px;height:5px;border-radius:3px;
  background:rgba(255,255,255,.28);margin:6px auto}
.kiln-fab-item{display:flex;align-items:center;min-height:44px;font-size:15px;padding:10px 12px}
.kiln-fab-primary{justify-content:center;min-height:50px;font-size:16px}
/* The docked pencil rides the sheet's corner as tap-again-to-close. The foot
   is the strip it sits in: it stays at the bottom of the sheet while the
   items scroll behind it, as tall as the pencil and clear of it on the right,
   so the pencil never lies on an item and "Done editing" is never cut off. */
#kiln-fab-menu{padding-bottom:0;scroll-padding-bottom:calc(84px + env(safe-area-inset-bottom,0px))}
.kiln-fab-foot{margin:4px -14px 0;border-radius:0;align-items:center;
  padding:10px 86px calc(22px + env(safe-area-inset-bottom,0px)) 14px}
.kiln-fab-foot button{min-height:44px;font-size:13.5px;padding:8px 12px}
.kiln-pal-kbd{display:none}
/* Status toasts: top-center, clear of FAB and keyboard. A hint, not a fixture:
   setStatus() takes it away after a few seconds, and a tap dismisses it. */
#kiln-fab-wrap .kiln-status{position:fixed;left:50%;right:auto;bottom:auto;
  top:calc(10px + var(--kiln-under,0px) + env(safe-area-inset-top,0px));transform:translateX(-50%);max-width:92vw;font-size:13px}
/* With the menu or a dialog up from the bottom, or the guide's last card in the
   middle of the screen, the line is at the very top again: below the site's
   bars it would lie on them. */
.kiln-menu-open #kiln-fab-wrap .kiln-status,body:has(#kiln-modal) #kiln-fab-wrap .kiln-status,
body:has(#kiln-guide-card) #kiln-fab-wrap .kiln-status{top:calc(10px + env(safe-area-inset-top,0px))}
#kiln-fab-wrap .kiln-status--act{font-size:14.5px;padding:6px 6px 6px 16px}
.kiln-status-act{min-height:40px;padding:6px 20px;font-size:14.5px}
/* Top-bar mode: same bar, thumb-height targets, finger-scrollable. */
#kiln-topbar{height:56px;-webkit-overflow-scrolling:touch}
body:has(#kiln-topbar){padding-top:56px!important}
#kiln-topbar button{min-height:44px;flex:none}
/* Modals → bottom sheets: drag-handle bar, sticky action row. */
#kiln-modal{align-items:flex-end;padding:0}
.kiln-modal-card{max-width:none;width:100%;box-sizing:border-box;border-radius:20px 20px 0 0;max-height:92dvh}
.kiln-modal-card::before{content:"";flex:none;width:42px;height:5px;border-radius:3px;background:#d7dade;margin:8px auto 0}
.kiln-modal-x{top:11px;right:9px;width:44px;height:44px;font-size:16px}
.kiln-modal-body h3{padding-right:42px}
.kiln-modal-body{padding:16px 16px calc(18px + env(safe-area-inset-bottom,0px))}
.kiln-modal-actions{position:sticky;bottom:0;background:#fff;padding:10px 0 4px;margin-top:14px}
.kiln-modal-actions button,.kiln-sug-actions button,.kiln-btn-pick{min-height:44px}
.kiln-form-panel input[type=text],.kiln-form-panel select{min-height:44px}
.kiln-form-panel label.kiln-form-req{min-height:44px;margin-bottom:4px}
.kiln-form-acts .kiln-btn-ghost,.kiln-form-panel #kiln-form-addfield{min-height:44px;min-width:44px}
#kiln-ws :is(.kiln-btn-ghost,summary),.kiln-sc-kind :is(.kiln-sc-fix,.kiln-sc-page,summary){min-height:40px}
#kiln-ws summary,.kiln-sc-kind summary{line-height:32px}
.kiln-ws-day{gap:4px 10px}
/* A dialog with three or four choices (a saved draft) had them all in one row,
   and the one most people want wrapped onto two lines. Two to a row, each on
   one line, with the plain primary one last, under the thumb. */
.kiln-modal-actions.kiln-acts-grid{flex-wrap:wrap}
.kiln-acts-grid button{flex:1 1 calc(50% - 4px);white-space:nowrap}
/* ⌘K palette: full screen instead — its input must stay top-anchored (keyboard). */
#kiln-modal.kiln-palette-wrap{align-items:stretch}
.kiln-palette-wrap .kiln-modal-card{max-width:none;height:100dvh;max-height:none;border-radius:0}
.kiln-palette-wrap .kiln-modal-card::before{display:none}
/* No backdrop to tap, no Esc on phones — show the ✕. */
.kiln-palette-wrap .kiln-modal-x{display:flex;background:rgba(255,255,255,.14);color:#e7e7ee}
.kiln-palette-wrap .kiln-pal-input{padding-right:58px}
.kiln-palette-wrap .kiln-modal-body{display:flex;flex-direction:column;padding:12px}
.kiln-pal-input{flex:none;padding:13px 14px}
.kiln-pal-list{flex:1;max-height:none;-webkit-overflow-scrolling:touch}
.kiln-pal-item{min-height:44px}
/* Text/image toolbar: fixed bar ABOVE the keyboard (pinToolbarMobile tracks
   the visual viewport; dragging is off). */
#kiln-toolbar{position:fixed;top:auto;width:100%;max-width:none;box-sizing:border-box;cursor:default;
  border-radius:14px 14px 0 0;border-left:none;border-right:none;border-bottom:none;
  padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px));gap:7px}
.kiln-tb-grip,.kiln-tb-label,.kiln-tb-gap{display:none}
.kiln-tb-fmt{min-width:40px;height:40px;font-size:14px}
.kiln-tb-save{min-height:40px;padding:5px 16px;font-size:13.5px}
.kiln-tb-cancel{min-height:40px;font-size:13.5px}
.kiln-style-select{height:40px}
#kiln-toolbar .kiln-href-input{flex:1;min-width:120px;width:auto}
#kiln-toolbar.kiln-tb-app :is(.kiln-tb-fmt,.kiln-tb-save,.kiln-tb-cancel,.kiln-href-input){height:44px;min-height:44px;box-sizing:border-box}
/* Its buttons in one row, and what is typed under them, beside Done. */
#kiln-toolbar.kiln-tb-app:has(.kiln-href-input)::after{content:"";order:1;flex:0 0 100%;height:0;margin-top:-7px}
#kiln-toolbar.kiln-tb-app .kiln-href-input{order:2;min-width:45%}
#kiln-toolbar.kiln-tb-app .kiln-href-input[data-act="alt"]{min-width:60%}
#kiln-toolbar.kiln-tb-app:has(.kiln-href-input) :is(.kiln-tb-save,.kiln-tb-cancel){order:3}
/* The toolbar's ✨ menu (inline-styled, assist.js) → small sheet. */
#kiln-ai-menu{left:0!important;right:0!important;top:auto!important;bottom:0!important;min-width:0!important;max-width:none!important;
  border-radius:16px 16px 0 0!important;box-shadow:0 -12px 48px rgba(0,0,0,.45)!important;
  padding:10px 14px calc(14px + env(safe-area-inset-bottom,0px))!important}
#kiln-ai-menu button{min-height:44px!important}
#kiln-ai-menu input{min-height:40px;font-size:16px!important}
/* Repeat blocks: thumb-size controls. One "more" button per block is always
   visible (no hover on touch); a tap on it opens that block's bar underneath
   it. The button keeps its corner either way, so the same spot closes it. */
.kiln-item-ctl{gap:8px;opacity:1;min-width:40px;min-height:40px}
.kiln-item-ctl button{width:40px;height:40px;border-radius:10px;font-size:16px;display:none}
.kiln-item-ctl.kiln-ctl-open button{display:inline-block}
.kiln-item-ctl .kiln-ctl-more{display:inline-block;position:absolute;top:0;right:0;font-size:20px;line-height:1}
/* At rest the button lets what is under it show through: on a narrow card it
   sits on the card's own words (a price, the end of a heading). */
.kiln-item-ctl:not(.kiln-ctl-open) .kiln-ctl-more{opacity:.6}
.kiln-item-ctl.kiln-ctl-open{padding-top:48px}
.kiln-item-ctl.kiln-ctl-open .kiln-ctl-more{background:var(--kiln-accent)}
/* Opened, the buttons used to lie over the block's own second line and the
   next block's words. They take a row of their own at the foot of the block
   instead, which grows to hold them (kiln-ctl-flow: set when the block's
   layout allows it). The "more" button keeps its corner. */
.kiln-item-ctl.kiln-ctl-open.kiln-ctl-flow{position:static;flex:0 0 100%;grid-column:1/-1;width:100%;max-width:none;
  box-sizing:border-box;padding:10px 0 2px;justify-content:flex-end}
.kiln-item-ctl.kiln-ctl-open.kiln-ctl-flow .kiln-ctl-more{top:8px;right:8px}
.kiln-item-ctl.kiln-ctl-open.kiln-ctl-flow.kiln-ctl-col{flex:0 0 auto}
/* In a table row the bar lives in its own cell and must not change the cell's
   size (the whole table would reflow). It stays one button wide; open, its
   buttons spill out along the row to the left of the "more" button. */
.kiln-ctl-cell .kiln-item-ctl{position:relative;width:40px;max-width:none;flex-wrap:nowrap;padding:0;opacity:1}
.kiln-ctl-cell .kiln-item-ctl .kiln-ctl-more{position:static;order:99}
.kiln-ctl-cell .kiln-item-ctl.kiln-ctl-open{padding:0}
.kiln-repeat-add{min-height:44px;font-size:14px}
.kiln-entry-ctl{padding:9px 14px;font-size:13.5px;min-height:40px}
.kiln-entry-add{min-height:44px;font-size:14px;width:100%}
.kiln-entry-acts button{min-height:44px;flex:1 1 40%}
/* Comments: thumb-size pins; popover + composer → bottom sheets. */
.kiln-cmt-pin{width:40px;height:40px;font-size:14px;border-radius:50% 50% 50% 5px}
#kiln-cmt-pop,#kiln-cmt-composer{left:0!important;right:0!important;top:auto!important;bottom:0!important;
  width:auto;max-width:none;border-radius:18px 18px 0 0;box-shadow:0 -14px 50px rgba(0,0,0,.4);
  padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px))}
#kiln-cmt-pop{max-height:70dvh;padding-top:30px}
.kiln-cmt-reply input,.kiln-cmt-reply button,.kiln-cmt-acts button{min-height:40px}
#kiln-cmt-hint{flex-wrap:wrap;top:calc(10px + env(safe-area-inset-top,0px))}
#kiln-cmt-hint button{min-height:40px}
/* Section chrome: add-section dividers stay visible (no hover on touch). */
/* No hover on a phone, so dividers show by themselves: only the two around
   the section last touched, not one between every pair of sections. */
.kiln-block-gap{opacity:0;pointer-events:none;height:44px}
.kiln-block-gap.kiln-gap-near{opacity:1;pointer-events:auto}
.kiln-block-gap button{padding:10px 18px;font-size:13px}
.kiln-block-remove{padding:11px 16px;font-size:12.5px}
/* Image chrome: size buttons inherit .kiln-tb-fmt 40px; bigger drag handle. */
#kiln-imgpop{max-width:96vw;flex-wrap:wrap;gap:7px;padding:8px}
.kiln-img-handle{width:32px;height:32px;border-width:3px}
.kiln-img-handle::after{inset:8px}
/* Helper bars wrap instead of overflowing a 390px screen. */
/* As wide as its words need, up to the screen: left to itself a box that starts
   at the middle of the screen is given only half of it, and stands tall and narrow. */
#kiln-pickbar{flex-wrap:wrap;width:max-content;max-width:94vw;top:calc(10px + env(safe-area-inset-top,0px))}
#kiln-pickbar button,#kiln-previewbar button{min-height:40px}
/* The bars that wait for an answer: as wide as the screen, above the pencil
   and its row of buttons. The top is the status line's, and the site's header's. */
#kiln-notices{left:8px;right:8px;top:auto;bottom:calc(140px + env(safe-area-inset-bottom,0px));transform:none;max-width:none;
  align-items:stretch}
#kiln-notices>*{max-width:none;width:auto;max-height:36dvh;overflow-y:auto}
#kiln-previewbar{flex-wrap:wrap;gap:8px 10px}
#kiln-previewbar>span{flex:1 1 100%}
#kiln-previewbar button{flex:1 1 0}
#kiln-scope-note,#kiln-presence{max-width:60vw;bottom:calc(14px + env(safe-area-inset-bottom,0px))}
}` + publishSheetCss(MOBILE_MQ) + imagePickerCss(MOBILE_MQ) + FRAMES_CSS + CROP_CSS + LOOK_CSS + ICON_CSS + NOTICE_CSS;
  document.head.appendChild(style);
}
