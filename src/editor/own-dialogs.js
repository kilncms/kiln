/**
 * The editor's own questions.
 *
 * (Two more act on a demo or a draft and used to ask nothing at all: "Start
 * over" and "Delete draft". They ask here too, and say what will be lost.)
 *
 * Four things were still asked in the browser's own grey box, which looks
 * like nothing else in the editor and says "OK" for whatever it is about to
 * do: deleting a comment thread, deleting a page (a box, then a second one to
 * type the file's name into), signing out with edits waiting, and the note
 * that goes with declining a suggestion. Each is one dialog of the editor's
 * now, whose buttons say what they do. So is the last of them: making text
 * editable whose words in the page's file are not the words on screen.
 *
 * ownDialogCopy and answerOf are pure and tested in node; askFirst needs a page.
 *
 * A fifth kind of question has two real answers and is asked by askWhich:
 * whose version of a field stands, when someone else changed it meanwhile.
 *
 * And some things are only told, with nothing to decide (tell): that a page
 * has nothing more to mark, or that changes must be published first. A
 * question whose yes destroys nothing sets `risky: false`, and its button is
 * then the ordinary colour, not the red one.
 */

/** Where the links to a page are, or were: "the menu and the blog list". */
const wherefrom = ({ menu, list }) => [menu && 'the menu', list && 'the blog list'].filter(Boolean).join(' and ');

/**
 * What a question says: { title, body, go, cancel } and, when something is
 * typed into it, `input`: { label } for a note, { label, match } for a name
 * that has to be typed before the button works. `tick` is the words of a box
 * that starts ticked: something done along with the yes. `pick` is one of a
 * list, chosen beforehand: { label, value, options: [{ value, says }] }.
 */
export function ownDialogCopy(kind, info = {}) {
  if (kind === 'delete-thread') {
    return { title: 'Delete this comment thread?',
      body: 'It is removed for everyone who can see comments, and it can’t be brought back.',
      cancel: 'Keep it', go: 'Delete thread' };
  }
  // (`listed: false`: a plain page on a site built from content files, whose Search & jump has no Deleted pages)
  if (kind === 'delete-page') {
    const name = String(info.path || '').split('/').pop();
    return { title: 'Delete this page?',
      body: `${info.path} comes off the site about a minute after it is deleted. You can bring it back ${info.listed === false ? 'in the dialog that follows' : 'from Deleted pages, in Search & jump'}.${info.links ? '' : ' Its link in the menu is not removed: take that out in Site menu.'}`,
      ...(info.links ? { tick: `Take it out of ${wherefrom(info.links)} too` } : {}),
      // Where visitors who still have its address go (forwarding.js): asked only where the site's host can send them.
      ...(info.lead ? { pick: { label: 'Visitors who still have its address go to', value: info.lead.start,
        options: [...info.lead.places.map(p => ({ value: p.href, says: p.name })), { value: '', says: 'Nowhere. They read that the page is not there.' }] } } : {}),
      input: { label: `To confirm, type the page’s file name: ${name}`, match: name },
      cancel: 'Keep the page', go: 'Delete page' };
  }
  // Told once the page is gone (tell). It is the last thing said on that page:
  // `last` leaves the dialog with no ✕: its button goes to the home page, and
  // `other` undoes the delete there and then (deleted-pages.js).
  if (kind === 'page-deleted') {
    return { title: 'This page was deleted',
      body: `${info.path} stays visible until your site’s host has published the change, which takes about a minute. ${info.took && (info.took.menu || info.took.list) ? `It is out of ${wherefrom(info.took)} too. A link to it in the text of another page stays, so take that out where you see one.`
        : 'Links to it on other pages are not removed: check your site menu, and any list of posts that names this page, and remove the link there.'}${info.took?.notLed ? ' Its address could not be led on to another page: a rule of this site is in the way.' : ''}${info.took?.forward ? ` Whoever still has its address goes to ${info.took.forward === '/' ? 'the home page' : info.took.forward} from then on.` : ''}${info.listed === false ? '' : ' Search & jump lists it under Deleted pages from now on.'}`,
      ok: 'Go to the home page', other: 'Bring it back', doing: 'Bringing it back…', last: true };
  }
  if (kind === 'sign-out') {
    const one = info.edits === 1;
    return { title: `Sign out and discard your edit${one ? '' : 's'}?`,
      body: `You have ${info.edits} unpublished edit${one ? '' : 's'} on this page. Signing out throws ${one ? 'it' : 'them'} away.`,
      cancel: 'Stay signed in', go: 'Discard and sign out' };
  }
  if (kind === 'decline') {
    return { title: 'Decline this suggestion?',
      // Nobody is behind an assistant's suggestion to read the note: it stays with the decision, for the owner.
      body: info.assistant ? 'Nothing on the site changes.' : 'Nothing on the site changes. The person who suggested it sees that it was declined, with your note if you write one.',
      input: { label: info.assistant ? 'A note to keep with it (optional)' : 'A note for them (optional)' },
      cancel: 'Cancel', go: 'Decline' };
  }
  if (kind === 'reads-differently') {
    return { title: 'This text reads differently in the page’s file',
      body: `On screen: “${info.onScreen}”. In the file: “${info.inFile}”. A script on the site may change it when the page loads. If you make it editable, edits replace the words in the file, and the script may go on changing what visitors see.`,
      cancel: 'Leave it', go: 'Make it editable' };
  }
  if (kind === 'remove-entry') {
    return { title: `Remove “${info.title}”?`,
      body: `It comes off the site once the site has rebuilt, in a minute or two. ${info.path} stays in the site’s history, and History can bring it back.`,
      cancel: 'Keep it', go: 'Remove' };
  }
  if (kind === 'go-back') {
    return { title: 'Go back to this version?',
      body: `${info.path} is put back as it was ${info.when}, and the site rebuilds with it. The version it has now stays in History.`,
      cancel: 'Cancel', go: 'Go back to this' };
  }
  if (kind === 'start-over') {
    // The demo: what this browser holds of it, named, so the question says what the answer costs.
    const n = info.unpublished || 0;
    const held = [info.published && 'what you published', info.draft && 'your saved draft',
      n && (n === 1 ? 'your unpublished edit' : `your ${n} unpublished edits`)].filter(Boolean);
    const list = held.length > 1 ? `${held.slice(0, -1).join(', ')} and ${held[held.length - 1]}` : (held[0] || 'everything you did here');
    return { title: 'Start the demo over?',
      body: `This clears your private demo in this browser: ${list}. Every page goes back to how it first was, and none of it can be brought back.`,
      cancel: 'Keep my demo', go: 'Start over' };
  }
  if (kind === 'delete-draft') {
    const n = info.changes || 0;
    return { title: 'Delete this draft?',
      body: `${n ? `The draft and the ${n} change${n === 1 ? '' : 's'} in it are` : 'The draft is'} thrown away, and can’t be brought back. ${info.demo ? 'What you have published stays as it is.' : 'The page that is live stays as it is.'}`,
      cancel: 'Keep the draft', go: 'Delete draft' };
  }
  throw new Error(`no such question: ${kind}`);
}

/**
 * What the dialog answers when its button is pressed with `typed` in its box:
 * true for a plain question, the words for a note, the name once it is the
 * name. null while a name does not match yet (the button does nothing).
 */
export function answerOf(copy, typed) {
  if (!copy.input) return true;
  const words = String(typed ?? '').trim();
  if (copy.input.match !== undefined) return words === copy.input.match ? words : null;
  return words;
}

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A dialog's words: one paragraph, or a list of short ones (`body` may be either). */
export function paragraphs(body) {
  return [].concat(body ?? []).map(p => `<p class="kiln-dim">${esc(p)}</p>`).join('');
}

/**
 * Ask. `modal` is main.js's dialog; the question goes over whatever panel is
 * open and gives it back when it is put away. Resolves with the answer
 * (answerOf), or null when it was put away any other way: the other button,
 * the ✕, Escape, a click outside. A question with a tick or a list to pick
 * from resolves with { answer, ticked, picked } instead of the answer.
 */
export function askFirst(modal, copy) {
  return new Promise((resolve) => {
    let answer = null;
    const m = modal(`
      <h3>${esc(copy.title)}</h3>
      ${paragraphs(copy.body)}
      ${copy.pick ? `<label>${esc(copy.pick.label)}
        <select id="kiln-ask-pick">${copy.pick.options.map(o => `<option value="${esc(o.value)}"${o.value === copy.pick.value ? ' selected' : ''}>${esc(o.says)}</option>`).join('')}</select></label>` : ''}
      ${copy.input ? `<label>${esc(copy.input.label)}
        <input type="text" id="kiln-ask-in" autocomplete="off" autocapitalize="off" spellcheck="false"></label>` : ''}
      ${copy.tick ? `<label class="kiln-np-check"><input type="checkbox" id="kiln-ask-tick" checked> <span>${esc(copy.tick)}</span></label>` : ''}
      <div class="kiln-modal-actions">
        <button class="kiln-btn-ghost" data-close>${esc(copy.cancel)}</button>
        <button class="kiln-btn-publish${copy.risky === false ? '' : ' kiln-btn-risky'}" id="kiln-ask-go">${esc(copy.go)}</button>
      </div>`, { over: true, onClose: () => resolve(answer) });
    m.classList.add('kiln-ask');
    const input = m.querySelector('#kiln-ask-in');
    const go = m.querySelector('#kiln-ask-go');
    const sync = () => { go.disabled = answerOf(copy, input ? input.value : '') === null; };
    if (input) {
      input.addEventListener('input', sync);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    }
    sync();
    go.onclick = () => {
      const a = answerOf(copy, input ? input.value : '');
      if (a === null) return;
      answer = copy.tick || copy.pick ? { answer: a, ticked: !!m.querySelector('#kiln-ask-tick')?.checked, picked: m.querySelector('#kiln-ask-pick')?.value ?? '' } : a;
      m._kilnClose();
    };
    // The keyboard starts on the box when there is one, and otherwise on the
    // button that changes nothing: Enter must not delete anything by itself.
    (input || m.querySelector('.kiln-modal-actions [data-close]')).focus();
  });
}

/**
 * Tell, with nothing to decide: { title, body, ok }. One button, which puts
 * the dialog away, as the ✕, Escape and a click outside do. Resolves then.
 * A dialog that is the last thing said (`last`) has no ✕: its one button is
 * all there is to press, and whoever told it decides where the person goes.
 *
 * `act`: what a second button (`copy.other`) does. It answers '' once it is
 * done, which puts the dialog away and resolves 'other', or the sentence that
 * says why it is not, which is shown here. The dialog stays until it answers.
 */
export function tell(modal, copy, act = null) {
  return new Promise((resolve) => {
    let did = '';
    const m = modal(`
      <h3>${esc(copy.title)}</h3>
      ${paragraphs(copy.body)}
      ${act ? '<p class="kiln-np-step" id="kiln-tell-said" role="status"></p>' : ''}
      <div class="kiln-modal-actions">
        ${act ? `<button class="kiln-btn-ghost" id="kiln-tell-other">${esc(copy.other)}</button>` : ''}
        <button class="kiln-btn-publish" data-close>${esc(copy.ok || 'OK')}</button>
      </div>`, { over: true, onClose: () => resolve(did) });
    m.classList.add('kiln-ask', 'kiln-tell');
    if (copy.last) m.querySelector('.kiln-modal-x')?.remove();
    const other = m.querySelector('#kiln-tell-other');
    if (other) other.onclick = async () => {
      const buttons = [...m.querySelectorAll('.kiln-modal-actions button')];
      const busy = (on) => { if (on) m.dataset.busy = '1'; else delete m.dataset.busy; for (const b of buttons) b.disabled = on; other.textContent = on ? copy.doing : copy.other; };
      busy(true);
      const why = await act();
      busy(false);
      if (!why) { did = 'other'; m._kilnClose(); return; }
      m.querySelector('#kiln-tell-said').textContent = why;
      other.focus();
    };
    m.querySelector('.kiln-modal-actions [data-close]').focus();
  });
}

/**
 * Ask which of two versions of one field stands, when someone else changed it
 * since the page was built (source-fields.js theirsOrMine): both are shown,
 * and each button says whose it keeps. Resolves 'theirs', 'mine', or null
 * when it was put away without choosing (the ✕, Escape, a click outside).
 * The keyboard starts on the button that leaves the site as it is.
 */
export function askWhich(modal, copy) {
  return new Promise((resolve) => {
    let answer = null;
    const m = modal(`
      <h3>${esc(copy.title)}</h3>
      <p class="kiln-dim">${esc(copy.body)}</p>
      <div class="kiln-which"><strong>Theirs</strong><div class="kiln-which-text">${esc(copy.theirs)}</div></div>
      <div class="kiln-which"><strong>Yours</strong><div class="kiln-which-text">${esc(copy.mine)}</div></div>
      <p class="kiln-dim">${esc(copy.note)}</p>
      <div class="kiln-modal-actions">
        <button class="kiln-btn-ghost" id="kiln-which-theirs">${esc(copy.keep)}</button>
        <button class="kiln-btn-publish" id="kiln-which-mine">${esc(copy.use)}</button>
      </div>`, { over: true, onClose: () => resolve(answer) });
    m.classList.add('kiln-ask', 'kiln-ask-which');
    const pick = (which) => () => { answer = which; m._kilnClose(); };
    m.querySelector('#kiln-which-theirs').onclick = pick('theirs');
    m.querySelector('#kiln-which-mine').onclick = pick('mine');
    m.querySelector('#kiln-which-theirs').focus();
  });
}
