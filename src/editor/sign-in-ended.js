/**
 * When a sign-in has ended.
 *
 * The worker ends an invited editor's sign-in by no longer knowing the
 * session: the person was taken off People (or taken off and added back), the
 * repository was renamed and the sessions under the old name went with it, or
 * the session ran out. From then on every request made with it is answered
 * 401. The owner's sign-in ends when the worker will no longer renew the
 * GitHub token.
 *
 * The editor used to do nothing with that answer: it did not start, showed
 * nothing, and kept the session, so /kiln sent the person straight back to a
 * page that did not start. This module says what a failed request means and
 * what the person is told. It reads only what every worker's answer already
 * carries (the status, `error`, `code`, `message`), so it works the same
 * against an older self-hosted worker.
 *
 * Pure: no DOM and no storage, so all of it is tested in node.
 */

/**
 * How this person signs in: the owner with GitHub, an invited editor with
 * Google or a link sent by email. So does an owner who has no GitHub account
 * ('kept': we keep the site's files, and the service's /auth/session answer
 * says `kept: true`). Which of the two is not known here, so no sentence
 * names one, and the sign-in card at the site's /kiln offers both.
 */
const withWhat = (way) => (way === 'github' ? ' with GitHub' : '');

/** The way for this person: `mode` is 'admin' for the owner, `kept` an owner without GitHub. */
export function wayOf({ mode = 'editor', kept = false } = {}) {
  if (mode !== 'admin') return 'google';
  return kept === true ? 'kept' : 'github';
}

/** What a kept owner is told where an invited editor is told to ask the site's owner: they are the owner. */
const KEPT_ASK = 'open the editor again from your Kiln dashboard at app.kilncms.com';

/** What a person the site refused is asked to do. `doing` is what a GitHub owner checks they still can ('read', 'write to'). */
function whatToDo(way, doing) {
  if (way === 'github') return `check that you can still ${doing} the repository on GitHub`;
  return way === 'kept' ? KEPT_ASK : 'ask the site’s owner';
}

/**
 * What a failed request says about the sign-in.
 *
 * `err` is what the GitHub transport throws ({ status, data }) or the same two
 * fields read off a worker answer. `err.signIn`, when set, is what was already
 * found out, and wins over the status: 'ended' or 'trouble' from the token
 * renewal, or 'stands' when the sign-in was checked and is good, so that a 401
 * is a refusal (worker-call.js).
 *
 *   kind 'ended'    the sign-in is over (a 401, whatever its body says)
 *   kind 'refused'  signed in, but this is not allowed (a 403)
 *   kind 'trouble'  no answer at all, a 5xx, a 429, or GitHub's own "asked
 *                   too often" 403: nothing about the person, and never a
 *                   reason to drop a sign-in or an edit
 *   kind 'other'    anything else; nothing is concluded about the sign-in
 *
 * `ownerMust` is true when the worker says the site's owner has something to
 * correct first (`code: "repo_changed"`); `message` is the worker's sentence
 * about it. `reason` is what a 403 gave as its reason, in the answer's own
 * words.
 */
export function readFailure(err) {
  const status = Number.isInteger(err?.status) ? err.status : 0;
  const data = err?.data && typeof err.data === 'object' ? err.data : {};
  const out = { kind: 'other', status, ownerMust: false, message: '', reason: '' };
  const limited = status === 429 || (status === 403 && rateLimited(data));
  if (err?.signIn === 'trouble' || (!err?.signIn && (noAnswer(err) || status >= 500 || status === 408 || limited))) {
    out.kind = 'trouble';
    out.trouble = noAnswer(err) ? 'unreachable' : limited ? 'busy' : 'failing';
  } else if (err?.signIn === 'ended' || (!err?.signIn && status === 401)) {
    out.kind = 'ended';
    out.ownerMust = data.code === 'repo_changed';
    if (out.ownerMust && typeof data.message === 'string') out.message = data.message.trim();
  } else if ((status === 403 && !rateLimited(data)) || (status === 401 && err?.signIn === 'stands')) {
    out.kind = 'refused';
    const said = [data.error, data.message].find(v => typeof v === 'string' && v.trim());
    out.reason = said ? said.trim().slice(0, 300) : '';
  }
  return out;
}

/** The request never got an answer: what fetch throws when the network or the worker is away. */
function noAnswer(err) {
  return !Number.isInteger(err?.status) && err?.name === 'TypeError' && /fetch|network|load failed/i.test(String(err?.message || ''));
}

/** GitHub answers 403 when it is asked too often: that is about the hour, not about the person. */
function rateLimited(data) {
  return /rate limit/i.test(`${typeof data.message === 'string' ? data.message : ''} ${typeof data.error === 'string' ? data.error : ''}`);
}

/**
 * Where "Sign in again" goes: the worker's own sign-in, coming back to the
 * page the person is on (`path` starts with "/"; both workers' sign-ins have
 * always taken any such path in return_to). `entry` is the site's own sign-in
 * card (/kiln, src/kiln.js), when it has one: an owner without GitHub and an
 * invited editor go there, and pick the way they have.
 */
export function signInUrl({ worker, origin, path, repo, way, entry = '' }) {
  const back = String(path || '/').startsWith('/') ? String(path || '/') : '/';
  if (entry && way !== 'github') return `${origin}${entry}?to=${encodeURIComponent(back)}`;
  const q = `origin=${encodeURIComponent(origin)}&return_to=${encodeURIComponent(back)}`;
  // keep=server: the owner's GitHub token stays on the worker, which answers
  // with a session for this repository (a worker that does not know it ignores it).
  return way === 'github'
    ? `${worker}/auth/login?${q}&repo=${encodeURIComponent(repo || '')}&keep=server`
    : `${worker}/google/login?${q}&repo=${encodeURIComponent(repo || '')}`;
}

/**
 * What the page says when it loads with a sign-in that has ended: one
 * sentence, and a button when signing in again is what helps.
 *
 *   way        'google' | 'github' | 'kept' (wayOf)
 *   ownerMust  the worker said the owner has something to correct
 *   message    the worker's sentence for the owner
 *   draft      unpublished edits to this page are saved in this browser
 */
export function endedNotice({ way, ownerMust = false, message = '', draft = false } = {}) {
  if (ownerMust) {
    return {
      text: (way === 'kept'
        ? `Your sign-in to edit this site has ended, and something has to be corrected before anyone can sign in again, so please ${KEPT_ASK}.`
        : 'Your sign-in to edit this site has ended, and the site’s owner has something to correct before anyone can sign in again, so please ask them.')
        + (draft ? ' The edits you had not published are saved in this browser for a week.' : ''),
      detail: message ? `For the owner: ${message}` : '',
      button: '',
    };
  }
  return {
    text: `Your sign-in to edit this site has ended, so please sign in again${withWhat(way)}`
      + (draft ? ' and the edits you had not published will be back on this page.' : '.'),
    detail: '',
    button: 'Sign in again',
  };
}

/**
 * What the page says when the editor could not start for a reason that is
 * not the sign-in: the worker or GitHub could not be reached or is failing
 * (`f.kind` 'trouble'), or answered 403 to reading the page ('refused').
 * The sign-in is kept, and the sentence says so.
 */
export function notStartedNotice({ way, f }) {
  if (f.kind === 'refused') {
    const ask = whatToDo(way, 'read');
    return {
      text: `Editing could not start on this page because the site did not allow it. You are still signed in, so please ${ask}.`,
      detail: f.reason ? `The answer was: ${f.reason}` : '',
      button: '',
    };
  }
  // Asked too often (a 429, or GitHub's own "rate limit" 403): reloading at
  // once only asks again, so the sentence says how long to wait.
  if (f.trouble === 'busy') {
    return {
      text: 'Editing could not start because too much was asked of the site just now. You are still signed in, so please wait a minute and then reload the page.',
      detail: '',
      button: 'Reload',
    };
  }
  return {
    text: 'Editing could not start just now. You are still signed in, so please reload the page to try again.',
    detail: '',
    button: 'Reload',
  };
}

/**
 * What the editor does when the page could not be read as it starts.
 * Returns null when there is nothing to say about it here (the caller
 * carries on as before), or { drop, notice, action }: `drop` says the stored
 * sign-in is to be removed, `notice` is the sentence, and `action` is what
 * its button does ('signin' or 'reload').
 *
 * An invited editor's sign-in is over on a 401. The owner's is over when the
 * token could not be renewed, or GitHub answers 401, or 403 to "who am I"
 * (`asking: 'who'`). Trouble and a 403 on reading the page drop nothing.
 */
export function onLoadFailure(err, { mode = 'editor', draft = false, asking = 'page', kept = false } = {}) {
  const f = readFailure(err);
  const way = wayOf({ mode, kept });
  const over = f.kind === 'ended' || (mode === 'admin' && asking === 'who' && f.kind === 'refused');
  if (over) return { drop: true, action: 'signin', notice: endedNotice({ way, ownerMust: f.ownerMust, message: f.message, draft }) };
  if (f.kind === 'trouble') return { drop: false, action: 'reload', notice: notStartedNotice({ way, f }) };
  if (f.kind === 'refused') return { drop: false, action: '', notice: notStartedNotice({ way, f }) };
  return null;
}

// ─── At Publish ──────────────────────────────────────────────────────────────

const editsAre = (n) => (n === 1 ? 'Your edit is' : `Your ${n} edits are`);

/**
 * Signing in again loads the page afresh. What of the unpublished work is
 * still there afterwards?
 *
 * counts: { edits, source, structural, files } as staged now (text edits to
 * the page, text edits to content files, changes to what is editable or to
 * sections, queued uploads).
 * saved: the browser's saved copy was read back and holds every text edit.
 * filesKept: how many of the queued uploads are kept beside it.
 *
 * Text edits and their uploads are what the saved copy holds ("Pick up where
 * you left off?"). Changes to what is editable, and added or removed
 * sections, are not in it.
 */
export function whatSurvives(counts, { saved = false, filesKept = 0 } = {}) {
  const text = counts.edits + counts.source;
  const textKept = text > 0 && saved;
  const filesLost = Math.max(0, counts.files - (textKept ? filesKept : 0));
  return { text, textKept, structuralLost: counts.structural, filesLost, all: textKept && !counts.structural && !filesLost };
}

/**
 * What the person is told when something they did found out that the sign-in
 * has ended. `publishing` is true when that something was Publish. Nothing
 * staged has been touched: this only says where things stand, before the
 * person leaves the page.
 *
 * `did` names what was being done, as the sentence says it was not: the
 * word in "Nothing was published" ('saved', 'scheduled', 'posted', 'sent',
 * 'undone'…). It is '' when nothing was being changed (a list was being
 * read, or the answer came to something the editor asked on its own), and
 * then the sentence does not speak of it.
 *
 * `typed` is what the person had typed into a panel when the answer came (a
 * comment, a note, a time, a name): { name, kept }. `name` is how a sentence
 * calls it ("your comment"); `kept` is true when the saved copy holds it, so
 * it comes back after signing in again. When it is not kept the dialog says
 * so and copying comes first.
 *
 * Returns { title, text, detail, status, signIn, copy, copyFirst }: `signIn`
 * offers "Sign in again", `copy` offers "Copy my text", and `copyFirst` says
 * the words would not survive signing in, so copying is the thing to do first.
 */
export function publishEnded({ way, ownerMust = false, message = '', counts, survives, publishing = true, did = publishing ? 'published' : '', typed = null }) {
  const n = counts.edits + counts.source;
  const anything = n + counts.structural + counts.files > 0;
  const Typed = typed ? capital(typed.name) : '';
  // A publish with nothing to send published nothing either way; anything else is named whenever it was being done.
  const said = did && (anything || typed || did !== 'published') ? did : '';
  const lead = said ? `Nothing was ${said}. ` : '';
  const out = {
    title: 'Your sign-in has ended',
    status: said ? `Not ${said}: your sign-in has ended.` : 'Your sign-in has ended.',
    text: '', detail: '', signIn: !ownerMust, copy: false, copyFirst: false,
  };
  if (ownerMust) {
    out.detail = message ? `For the owner: ${message}` : '';
    out.text = way === 'kept'
      ? `${lead}Something has to be corrected before anyone can sign in again, so please ${KEPT_ASK}.`
      : `${lead}The site’s owner has something to correct before anyone can sign in again, so please ask them.`;
    if (n) {
      out.copy = true;
      out.text += survives.textKept
        ? ` ${editsAre(n)} saved in this browser for a week: copy your text to keep it longer.`
        : ` ${editsAre(n)} still on this page, but only until it is closed: copy your text to keep it.`;
    } else if (typed) {
      out.copy = true;
      out.text += ` ${Typed} is still here, but only until this page is closed: copy your text to keep it.`;
    }
    return out;
  }
  if (!anything && !typed) {
    out.text = `${lead}Please sign in again${withWhat(way)} to carry on.`;
    return out;
  }
  const back = `saved in this browser and will be back on this page when you have signed in again${withWhat(way)}`;
  if (!anything && typed.kept) {
    out.text = `${lead}${Typed} is ${back}.`;
    return out;
  }
  if (survives.all && (!typed || typed.kept)) {
    out.text = `${lead}${editsAre(n)} ${back}${typed ? `, and so will ${typed.name}` : ''}.`;
    return out;
  }
  const parts = [`${lead}Signing in again${withWhat(way)} loads this page afresh.`];
  if (n && survives.textKept) parts.push(`${editsAre(n)} saved in this browser and will be back.`);
  if (n && !survives.textKept) parts.push(`This browser could not save ${n === 1 ? 'your edit, so it' : 'your edits, so they'} will not be here afterwards.`);
  if (survives.structuralLost) parts.push('Parts you made editable, added or removed cannot be saved and will need doing again.');
  if (survives.filesLost) parts.push('The pictures or files you added could not be saved and will need adding again.');
  if (typed) parts.push(typed.kept ? `${Typed} is saved in this browser and will be back.` : `${Typed} cannot be saved and will need typing again.`);
  if (n || typed) {
    out.copy = true;
    out.copyFirst = (n > 0 && !survives.textKept) || (!!typed && !typed.kept);
    if (n || !typed.kept) parts.push('Copy your text first to be sure of it.');
  }
  out.text = parts.join(' ');
  return out;
}

// The service's word for "not one of your pages". The sentence above it says that already, in words a person reads.
const reasonSaid = (reason) => (/outside your editing scope/i.test(reason) ? '' : reason);

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What the person is told when a publish is answered 403: they are signed
 * in, and this change is not theirs to make (taken off this page, a kind of
 * access that does not include it, or a change only the owner may make).
 * Signing in again would not help, so it is not offered; the text can be
 * copied. `did` is the word for what was being done, and `typed` what had
 * been typed into a panel (see publishEnded): it is still on screen, and can
 * be copied.
 */
export function publishRefused({ way, reason = '', counts, did = 'published', typed = null }) {
  const n = counts.edits + counts.source;
  const ask = whatToDo(way, 'write to');
  return {
    title: `This was not ${did}`,
    status: `Not ${did}: your sign-in does not allow this change.`,
    text: `Your sign-in does not allow this change, so nothing was ${did}. `
      + (n ? `${editsAre(n)} still on this page: copy your text to keep it, and ${ask}.`
        : typed ? `${capital(typed.name)} is still here: copy your text to keep it, and ${ask}.`
          : `Please ${ask}.`),
    detail: reasonSaid(reason) ? `The answer was: ${reason}` : '',
    signIn: false,
    copy: n > 0 || !!typed,
  };
}

/**
 * The status line when Publish met trouble that has nothing to do with the
 * person (see readFailure): nothing is dropped, and it says so. `did` is the
 * word for what was being done (see publishEnded); with '' the line starts at
 * what happened.
 */
export function publishTrouble(f, counts, did = 'published') {
  const n = counts.edits + counts.source;
  const here = n === 1 ? 'Your edit is still here' : n ? `Your ${n} edits are still here` : 'Nothing was lost';
  const say = (what) => (did ? `Not ${did}: ${what}` : what.charAt(0).toUpperCase() + what.slice(1));
  if (f.trouble === 'unreachable') return say(`the site could not be reached. ${here}, so please check your connection and try again.`);
  if (f.trouble === 'busy') return say(`too much was asked of the site just now. ${here}, so please try again in a minute.`);
  return say(`the site had a problem just now. ${here}, so please try again in a moment.`);
}

/**
 * The line when something that was only being read (a list, an earlier
 * version) is answered 403: nothing was being changed, so there is nothing to
 * keep and no dialog, and the person is still signed in.
 */
export function readRefused({ way, reason = '' }) {
  const ask = whatToDo(way, 'read');
  return `The site did not allow this. You are still signed in, so please ${ask}.${reasonSaid(reason) ? ` The answer was: ${reason}` : ''}`;
}

/** The unpublished text as something to paste elsewhere: each edit's name, then its words. */
export function editsAsText(items) {
  return (items || [])
    .map(i => ({ label: String(i?.label ?? '').trim(), text: String(i?.text ?? '').trim() }))
    .filter(i => i.text)
    .map(i => (i.label ? `${i.label}\n${i.text}` : i.text))
    .join('\n\n');
}

/**
 * The status line once the edits are back after signing in again. `typed` is
 * how what had been typed into a panel is called ("your comment"), when that
 * is back too; `suggest`, whether this person sends edits for review and
 * publishes nothing.
 */
export function backAfterSignIn(n, files = 0, typed = '', suggest = false) {
  if (!n) return typed ? `You are signed in again, and ${typed} is back on this page.` : 'You are signed in again.';
  const withIt = [files ? 'the files they added' : '', typed].filter(Boolean).join(' and ');
  return `You are signed in again, and ${n === 1 ? 'your edit is' : `your ${n} edits are`} back on this page${withIt ? `, with ${withIt}` : ''}. ${suggest ? 'Send for review' : 'Publish'} when ready.`;
}
