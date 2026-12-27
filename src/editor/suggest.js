/**
 * Suggest mode + preview links: Google-Docs "suggesting" for websites.
 *
 * A suggest-mode editor's Publish becomes a SUGGESTION — the same field-level
 * edits a live publish sends, parked on the worker until the owner approves
 * (approve = the worker re-applies them by key against the CURRENT page, so
 * interim publishes to other fields survive). Admins get a review queue with
 * per-field before/after; optionally each suggestion also lands on a
 * kiln/suggest-<name> scratch branch so branch-deploy hosts build a preview.
 *
 * Editor chrome only — main.js hands its seams in via initSuggest(deps) (no
 * circular import, same pattern as palette.js). Everything suggester-authored
 * that the review UI shows goes through textContent, never innerHTML.
 */

import { notDone, said } from './plain-failure.js';
import { demoSays } from './tryout.js';
import { askFirst, ownDialogCopy } from './own-dialogs.js';
import { MY_TITLE, MY_LEAD, MY_NONE, MY_NOT_READ, myRows, myItem, newlyDecided, latestDecision, decidedLine, waitingLine,
  dotShown, seenKey, readSeen, keepSeen } from './my-suggestions.js';
import { CLASH_COLUMNS, CLASH_LINE, CLASH_USE, clashRows } from './changed-since.js';
import { applyEdits, readValues, wordsUnder } from '../engine.js';
import { editFile } from '../github.js';

let deps = null;

export function initSuggest(d) {
  if (!deps) deps = d;
}

/**
 * The preview URL for a branch: CF-Pages-style branch-alias sanitization —
 * lowercase, every run of non-alphanumerics → '-', trim '-', cap 28 chars —
 * substituted for {branch} in the template. Pure; exported for tests.
 *   previewUrl('kiln/suggest-Ana', 'https://{branch}.site.pages.dev')
 *     → 'https://kiln-suggest-ana.site.pages.dev'
 */
export function previewUrl(branch, template) {
  const alias = String(branch).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
    .replace(/-+$/, '');
  return String(template).replaceAll('{branch}', alias);
}

/** "3 min ago" for the review queue. */
function timeAgo(ts) {
  const m = (Date.now() - (ts || 0)) / 60000;
  if (m < 1.5) return 'just now';
  if (m < 90) return `${Math.round(m)} min ago`;
  const h = m / 60;
  if (h < 36) return `${Math.round(h)} hr ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Readable text of an HTML fragment (DOMParser is inert — nothing executes). */
function textOf(html) {
  if (html === undefined || html === null) return '';
  const doc = new DOMParser().parseFromString(String(html), 'text/html');
  return (doc.body.textContent || '').trim().replace(/\s+/g, ' ');
}

/** Build an element; `text` always goes through textContent (user content!). */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** An "open in new tab" chrome link (never user-supplied hrefs). */
function extLink(href, label) {
  const a = el('a', 'kiln-btn-ghost', label);
  a.href = href; a.target = '_blank'; a.rel = 'noopener';
  return a;
}

// ─── Suggest-mode publishing (the editor's Publish, rerouted) ────────────────

export function suggestChanges() {
  const { state, cfg, modal, setStatus, stopped, noteTyped } = deps;
  if (cfg.sandbox) {
    setStatus(demoSays('suggestions'), 'idle');
    return;
  }
  // Suggestions carry field edits only (same limit as drafts/schedules): a
  // queued image upload or added section can't ride a suggestion, and silently
  // dropping them would publish a broken half. Make the user unwind those first.
  if (state.pendingBinaries.size || state.pendingStructural.length) {
    setStatus('Suggestions carry text edits only. Undo new images / added sections first (⌘Z)', 'error');
    return;
  }
  if (!state.pending.size) return;
  const n = state.pending.size;
  const m = modal(`
    <h3>Suggest ${n} change${n > 1 ? 's' : ''}</h3>
    <p class="kiln-dim">Nothing goes live yet. The site owner reviews and approves your suggestion.</p>
    <label>Note for the reviewer (optional) <input type="text" id="kiln-sug-note" maxlength="200" placeholder="What you changed, in a line"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-sug-go">Send suggestion</button>
    </div>
    <p class="kiln-np-step" id="kiln-sug-status"></p>`);
  const status = m.querySelector('#kiln-sug-status');
  // a note typed for a suggestion that was stopped, brought back after signing in again
  m.querySelector('#kiln-sug-note').value = String(deps.note() || '').slice(0, 200);
  m.querySelector('#kiln-sug-go').onclick = async () => {
    const note = m.querySelector('#kiln-sug-note').value.trim();
    m.querySelector('#kiln-sug-go').disabled = true;
    try {
      const r = await sendSuggestion(note, (text) => { status.textContent = text; });
      deps.noteDone();
      m.remove();
      setStatus(r.previewSkipped
        ? 'Suggested ✓ Awaiting approval (preview skipped)'
        : 'Suggested ✓ Awaiting approval', 'saved');
    } catch (err) {
      console.error('[kiln] suggest', err);
      m.querySelector('#kiln-sug-go').disabled = false;
      status.textContent = stopped(err, 'sent', () => (m.isConnected ? noteTyped(m.querySelector('#kiln-sug-note').value) : null))
        || `${notDone('Your suggestion was not sent.', err)} Your edits are still here.`;
    }
  };
}

/**
 * Send the staged field edits to the site owner as a suggestion. Used by the
 * dialog above and by the publish sheet. Throws when it did not go through
 * (the edits stay staged); on success the stage is retired.
 * Returns { previewSkipped }.
 */
export async function sendSuggestion(note, onStatus = () => {}) {
  // Counted as a save from here until the service has answered or the attempt has failed (sending.js).
  return deps.whileSending(() => sendSuggestionNow(note, onStatus));
}

async function sendSuggestionNow(note, onStatus) {
  const { state, cfg, flattenPending, ask, retireStaged, stagedNow } = deps;
  const edits = flattenPending(), sent = stagedNow();
  onStatus('Sending your suggestion…');
  // Best-effort preview branch: the suggestion must go through even when the
  // scratch-branch write fails (no branch-deploy host, network blip, …).
  let branch = null, baseSha = null, previewSkipped = false;
  if (cfg.preview) {
    onStatus('Making the preview…');
    try { ({ branch, baseSha } = await writePreviewBranch(edits)); }
    catch (err) { console.warn('[kiln] suggest preview', err); previewSkipped = true; }
    onStatus('Sending your suggestion…');
  }
  // Each edit goes with the words it replaces, as this page had them when it was
  // opened: if the page was changed meanwhile, the owner is asked (worker/field-words.js).
  const had = typeof state.page.text === 'string' ? wordsUnder(state.page.text, edits) : [];
  const body = { repo: cfg.repo, path: state.page.path, edits: edits.map((e, i) => (typeof had[i] === 'string' ? { ...e, was: had[i] } : e)), note: String(note || '').slice(0, 200) };
  if (branch) { body.branch = branch; body.baseSha = baseSha; }
  const data = await ask('/suggestions', { method: 'POST', body });
  if (!data.suggestion) throw said(data.error || 'The site did not take the suggestion');
  // The edits now live in the suggestion on the worker — retire them here,
  // exactly like a schedule handoff (stage + undo history + markers).
  retireStaged(sent);
  // "My suggestions" is in the menu from now on, without waiting for the next look at the service.
  signs = { waiting: 0, mine: [data.suggestion, ...signs.mine.filter(s => s.id !== data.suggestion.id)] };
  paintSuggestSigns();
  return { previewSkipped };
}

/**
 * Commit the fully-applied page to a kiln/suggest-<name> scratch branch so a
 * branch-deploy host builds a shareable preview. The branch is created from
 * the live head when missing; when it already exists we just commit the page
 * onto it (ref rewinds need force, which editor sessions rightly can't do).
 * Returns { branch, baseSha } — baseSha is the live head this was based on.
 */
async function writePreviewBranch(edits) {
  const { state, cfg, ghRequest } = deps;
  const slug = String(state.user || 'editor').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'editor';
  const branch = `kiln/suggest-${slug}`;
  const head = await ghRequest('GET', `/repos/${cfg.repo}/git/ref/${encodeURIComponent('heads/' + (cfg.branch || 'main'))}`);
  const baseSha = head.object.sha;
  try {
    await ghRequest('POST', `/repos/${cfg.repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: baseSha });
  } catch { /* already exists — reuse; the page commit below refreshes it */ }
  await editFile(state.gh, cfg.repo, state.page.path, branch,
    () => applyEdits(state.page.text, edits).html,
    `Suggestion preview: ${state.page.path} (via Kiln)`);
  return { branch, baseSha };
}

// ─── Admin review queue ──────────────────────────────────────────────────────

let badgeBusy = false;

// What the last look at the service found: how many suggestions wait for an
// owner, or an invited suggester's own. Kept so the signs can be drawn again
// once the menu exists (the first answer can come before it does).
let signs = { waiting: 0, mine: [] };
let saidWaiting = false;                  // an owner is told once on each page load
let askedOnce = false;                    // the service has been asked on this page load
let seenHere = { looked: 0, told: 0 };    // "last looked", should the browser keep nothing

/** "Last looked" for this person on this site, from the browser, or from this tab when the browser keeps nothing. */
function seenRead() {
  let kept = readSeen(null);
  try { kept = readSeen(localStorage.getItem(seenKey(deps.cfg.repo, deps.state.user))); } catch { /* a browser that keeps nothing */ }
  return { looked: Math.max(kept.looked, seenHere.looked), told: Math.max(kept.told, seenHere.told) };
}
function seenKeep(seen) {
  seenHere = seen;
  try { localStorage.setItem(seenKey(deps.cfg.repo, deps.state.user), keepSeen(seen)); } catch { /* kept for this tab only */ }
}

/** Whether this person is an invited person who may only suggest. */
function suggester() {
  return deps.mode !== 'admin' && !!deps.suggestMode?.();
}

/**
 * Ask the service what waits (an owner) or what became of this person's own
 * suggestions (a suggester), and draw the signs. Lazy: it rides the presence tick.
 */
export async function refreshSuggestBadge() {
  if (!deps || deps.cfg.sandbox) return;
  const { cfg, ask } = deps;
  const admin = deps.mode === 'admin';
  if (!admin && !suggester()) return;
  if (badgeBusy) return;
  badgeBusy = true;
  askedOnce = true;
  try {
    const data = await ask(`/suggestions?repo=${encodeURIComponent(cfg.repo)}`);
    signs = admin ? { waiting: data.counts?.open || 0, mine: [] } : { waiting: 0, mine: data.suggestions || [] };
    paintSuggestSigns();
  } catch { /* best-effort, like presence */ }
  finally { badgeBusy = false; }
}

/**
 * Once the menu is drawn: ask the service if it has not been asked yet on this
 * page load (the first presence answer can come before the menu exists, and
 * the next look is a minute and a half away), or draw what is already known.
 */
export function startSuggestSigns() {
  if (askedOnce) paintSuggestSigns();
  else refreshSuggestBadge();
}

/**
 * Draw the signs from what is known: the number beside "Suggestions", the
 * "My suggestions" entry, the small dot on the Kiln button, and the one
 * sentence in the status line. An owner is told once on each page load that
 * suggestions wait. A suggester is told once about each decision. The
 * sentence waits while the status line is busy with a save or a failure.
 */
export function paintSuggestSigns() {
  if (!deps || deps.cfg.sandbox) return;
  const admin = deps.mode === 'admin';
  const mine = suggester() ? signs.mine : [];
  const badge = document.getElementById('kiln-sug-badge');
  if (badge) { badge.hidden = !signs.waiting; badge.textContent = String(signs.waiting); }
  const item = document.getElementById('kiln-mysuggestions');
  if (item) item.hidden = !myItem({ suggest: suggester(), count: mine.length }).show;
  const seen = seenRead();
  const dot = document.getElementById('kiln-fab-dot');
  if (dot) dot.hidden = !dotShown({ admin, waiting: signs.waiting, mine, looked: seen.looked });
  const line = document.getElementById('kiln-status');
  if (!line || (!line.hidden && /kiln-status--(saving|error)/.test(line.className))) return;
  if (admin) {
    if (signs.waiting > 0 && !saidWaiting) {
      saidWaiting = true;
      deps.setStatus(waitingLine(signs.waiting), 'idle');
    }
    return;
  }
  const untold = newlyDecided(mine, Math.max(seen.looked, seen.told));
  if (untold.length) {
    deps.setStatus(decidedLine(untold, { root: deps.cfg.root }), untold.length === 1 && untold[0].status === 'approved' ? 'saved' : 'idle');
    seenKeep({ looked: seen.looked, told: latestDecision(untold) });
  }
}

/** A suggester's own list: each suggestion they sent, and where it stands. Looking at it clears the dot. */
export async function mySuggestionsPanel() {
  const { cfg, modal, ask, stopped, escapeHtml } = deps;
  const m = modal(`
    <h3>${escapeHtml(MY_TITLE)}</h3>
    <p class="kiln-dim">${escapeHtml(MY_LEAD)}</p>
    <div id="kiln-mysug-list" class="kiln-inv-list">Loading…</div>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
  const list = m.querySelector('#kiln-mysug-list');
  let data;
  try {
    data = await ask(`/suggestions?repo=${encodeURIComponent(cfg.repo)}`);
  } catch (e) {
    list.textContent = '';
    list.appendChild(el('p', 'kiln-dim', stopped(e) || MY_NOT_READ));
    return;
  }
  signs = { waiting: 0, mine: data.suggestions || [] };
  const rows = myRows(signs.mine, { root: cfg.root });
  list.textContent = '';
  if (!rows.length) list.appendChild(el('p', 'kiln-dim', MY_NONE));
  for (const r of rows) {
    // Every word of a row goes in as text: the owner's note is somebody else's writing.
    const row = el('div', 'kiln-inv-row');
    const words = el('span');
    words.append(el('strong', '', r.page), el('small', '', ` ${r.where} · ${r.sent}`), el('br'), el('span', `kiln-mysug-${r.state}`, r.stands));
    if (r.note) words.append(el('br'), el('small', '', r.note));
    row.appendChild(words);
    list.appendChild(row);
  }
  // They have now seen every decision in the list: the dot goes, and the status line does not repeat them.
  const seen = seenRead();
  const latest = latestDecision(signs.mine);
  seenKeep({ looked: Math.max(seen.looked, latest), told: Math.max(seen.told, latest) });
  paintSuggestSigns();
}

export async function suggestionsPanel() {
  const { cfg, modal } = deps;
  const m = modal(`
    <h3>Suggestions</h3>
    <p class="kiln-dim">Approving a suggestion publishes the suggested change on top of the page as it is
    now, saved in the name of whoever suggested it. Declining publishes nothing.</p>
    <div id="kiln-sug-list" class="kiln-inv-list">Loading…</div>
    <div id="kiln-sug-decided"></div>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
  if (cfg.sandbox) {
    m.querySelector('#kiln-sug-list').innerHTML =
      `<p class="kiln-dim">${deps.escapeHtml(demoSays('suggestions'))}</p>`;
    return;
  }
  await renderSuggestions(m);
}

async function renderSuggestions(m) {
  const { cfg, ask, stopped } = deps;
  const list = m.querySelector('#kiln-sug-list');
  const decidedBox = m.querySelector('#kiln-sug-decided');
  if (!list) return;   // panel was closed mid-refresh
  let data;
  try {
    data = await ask(`/suggestions?repo=${encodeURIComponent(cfg.repo)}`);
  } catch (e) {
    list.textContent = '';
    list.appendChild(el('p', 'kiln-dim', stopped(e) || 'The suggestions could not be read just now. Try again in a moment.'));
    return;
  }
  const all = data.suggestions || [];
  const open = all.filter(s => s.status === 'open');
  const decided = all.filter(s => s.status !== 'open').slice(0, 20);

  list.innerHTML = open.length ? '' : '<p class="kiln-dim">Nothing waiting. Suggestions from editors and assistants show up here.</p>';
  for (const sug of open) list.appendChild(suggestionRow(m, sug));

  decidedBox.innerHTML = '';
  if (decided.length) {
    const det = el('details', 'kiln-sug-decided');
    det.appendChild(el('summary', '', `Decided (${decided.length}${data.truncated ? '+' : ''})`));
    for (const s of decided) {
      const row = el('div', 'kiln-inv-row');
      const span = el('span');
      span.append(
        el('strong', '', `${s.status === 'approved' ? '✓' : '✕'} ${s.by || 'someone'}`),
        el('small', '', ` ${s.page}${s.note ? ` · “${s.note}”` : ''} · ${s.status} ${s.decided?.ts ? timeAgo(s.decided.ts) : ''}${s.decided?.note ? ` · “${s.decided.note}”` : ''}`),
      );
      row.appendChild(span);
      if (s.commit?.url) row.appendChild(extLink(s.commit.url, 'See the change ↗'));
      det.appendChild(row);
    }
    decidedBox.appendChild(det);
  }
}

/** One open suggestion: header row + expandable per-field before/after + actions. */
function suggestionRow(m, sug) {
  const { cfg, setStatus, ask, stopped, fetchFile, humanizeKey } = deps;
  const wrap = el('div', 'kiln-sug-item');
  const head = el('div', 'kiln-inv-row');
  const label = el('span');
  const nEdits = (sug.edits || []).length;
  label.append(
    el('strong', '', `Suggested by ${sug.by || 'someone'}`),   // an assistant's name ends in "(assistant)"
    el('small', '', ` ${timeAgo(sug.ts)} · ${sug.page} · ${nEdits} edit${nEdits > 1 ? 's' : ''}${sug.note ? ` · “${sug.note}”` : ''}`),
  );
  head.appendChild(label);

  const actions = el('span', 'kiln-sug-actions');
  const reviewBtn = el('button', 'kiln-btn-ghost', 'Review');
  actions.appendChild(reviewBtn);
  if (sug.branch && cfg.preview) actions.appendChild(extLink(previewUrl(sug.branch, cfg.preview), 'Open preview ↗'));
  const declineBtn = el('button', 'kiln-btn-ghost', 'Decline');
  const approveBtn = el('button', 'kiln-btn-publish', 'Approve');
  actions.append(declineBtn, approveBtn);
  head.appendChild(actions);
  wrap.appendChild(head);

  const err = el('p', 'kiln-sug-err');
  err.hidden = true;
  // Per-field before/after, loaded on first expand: current value (readValues on
  // the fetched live page) beside the suggested one. Plain text on both sides.
  const diff = el('div', 'kiln-sug-diff');
  diff.hidden = true;
  // The three words side by side, when the page's changed after this was suggested.
  const clash = el('div', 'kiln-sug-diff');
  clash.hidden = true;
  wrap.append(err, clash, diff);
  let seen = null;   // the service's mark for the words the owner has been shown there
  const showClash = (data) => {
    seen = data.seen || null;
    clash.textContent = '';
    const cols = (cells, cls) => {
      const row = el('div', `kiln-sug-cols kiln-sug-cols-4${cls ? ` ${cls}` : ''}`);
      cells.forEach((text, i) => {
        const cell = el('span', cls ? '' : ['', 'kiln-sug-was', 'kiln-sug-now', 'kiln-sug-after'][i], text);
        if (!cls && i) cell.dataset.col = CLASH_COLUMNS[i];   // its heading, on a phone
        row.appendChild(cell);
      });
      clash.appendChild(row);
    };
    cols(CLASH_COLUMNS, 'kiln-sug-colhead');
    for (const cells of clashRows(data.changed, { name: humanizeKey, textOf })) cols(cells);
    clash.hidden = false;
    diff.hidden = true;
    reviewBtn.textContent = 'Review';
    approveBtn.textContent = CLASH_USE;
    err.textContent = CLASH_LINE;
    err.hidden = false;
  };
  let loaded = false;
  reviewBtn.onclick = async () => {
    diff.hidden = !diff.hidden;
    reviewBtn.textContent = diff.hidden ? 'Review' : 'Hide';
    if (loaded || diff.hidden) return;
    loaded = true;
    diff.textContent = 'Loading the live page…';
    let values = {}, doc = null;
    try {
      const file = await fetchFile(sug.page);
      values = readValues(file.text);
      doc = new DOMParser().parseFromString(file.text, 'text/html');   // inert
    } catch (e) {
      // page unreadable — show the suggested side only, and say why when the answer says something about the sign-in
      const line = stopped(e);
      if (line) { err.textContent = line; err.hidden = false; }
    }
    diff.textContent = '';
    const header = el('div', 'kiln-sug-cols kiln-sug-colhead');
    for (const t of ['Section', 'Now', 'Suggested']) header.appendChild(el('span', '', t));
    diff.appendChild(header);
    for (const e of sug.edits || []) {
      const row = el('div', 'kiln-sug-cols');
      let before, after;
      if (e.attr !== undefined) {
        let cur = null;
        try { cur = doc?.querySelector(`[data-cms="${CSS.escape(e.key)}"]`)?.getAttribute(e.attr); } catch { /* bad key */ }
        before = cur ?? '(nothing)';
        after = String(e.value);
      } else {
        before = values[e.key] === undefined ? '(nothing)' : textOf(values[e.key]);
        after = textOf(e.html);
        // A markup-only change reads as "no change" in plain text — fall back to
        // the raw source so the reviewer still sees WHAT differs (still inert:
        // both sides render via textContent).
        if (before === after && values[e.key] !== undefined && String(values[e.key]).trim() !== String(e.html).trim()) {
          before = String(values[e.key]);
          after = String(e.html);
        }
      }
      row.append(
        el('span', '', humanizeKey(e.key) + (e.attr ? ` (${e.attr})` : '')),
        el('span', 'kiln-sug-before', before),
        el('span', 'kiln-sug-after', after),
      );
      diff.appendChild(row);
    }
  };

  const decide = async (approve, note) => {
    approveBtn.disabled = declineBtn.disabled = true;
    err.hidden = true;
    try {
      let data;
      try {
        data = await deps.whileSending(() => ask('/suggestions/decide', { method: 'POST', body: { repo: cfg.repo, id: sug.id, approve, ...(note && { note }), ...(approve && { seen }) } }));
      } catch (e2) {
        if (!Number.isInteger(e2.status)) throw e2;
        if (e2.status === 409 && e2.data?.code === 'changed') {
          showClash(e2.data);
          approveBtn.disabled = declineBtn.disabled = false;
          return;
        }
        // The worker answered. An ended sign-in, a refusal and trouble are said
        // as everywhere else; 409 (page moved) and 422 (couldn't apply / guard)
        // leave the suggestion open on the worker — keep the row with an
        // inline explanation.
        // a note typed for the editor (in a dialog, now closed) is offered as a copy
        err.textContent = stopped(e2, approve ? 'approved' : 'declined', note ? { name: 'your note', text: note } : null) || (e2.status === 409
          ? 'The page changed while approving. Try again.'
          : notDone(approve ? 'That was not approved.' : 'That was not declined.', e2));
        err.hidden = false;
        approveBtn.disabled = declineBtn.disabled = false;
        return;
      }
      if (approve) {
        const commit = data.suggestion?.commit;
        if (commit?.url) setStatus('Approved ✓ See the change', 'saved', { href: commit.url });
        else setStatus('Approved ✓ The page already matched', 'saved');
      } else {
        setStatus('Declined. Nothing changed', 'idle');
      }
      await renderSuggestions(m);
      refreshSuggestBadge();
    } catch (e2) {
      console.error('[kiln] suggestion', e2);
      err.textContent = stopped(e2, approve ? 'approved' : 'declined') || notDone(approve ? 'That was not approved.' : 'That was not declined.', e2);
      err.hidden = false;
      approveBtn.disabled = declineBtn.disabled = false;
    }
  };
  approveBtn.onclick = () => decide(true);
  declineBtn.onclick = async () => {
    // The editor's own question (own-dialogs.js), with a box for the note.
    const note = await askFirst(deps.modal, ownDialogCopy('decline', { assistant: !!sug.assistant }));
    if (note === null) return;   // put away: nothing is declined
    decide(false, note);
  };
  return wrap;
}

// ─── Share a preview link (drafts branch) ────────────────────────────────────

export async function sharePreviewPanel() {
  const { state, cfg, modal, setStatus, escapeHtml, saveDraft, journalAdd } = deps;
  const done = '<div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>';
  if (cfg.sandbox) {
    modal(`<h3>Share a preview link</h3>
      <p class="kiln-dim">${escapeHtml(demoSays('preview'))}</p>${done}`);
    return;
  }
  if (!cfg.preview) {
    // One-line config, spelled out — this is the whole setup.
    modal(`<h3>Share a preview link</h3>
      <p class="kiln-dim">One config line tells Kiln where your host serves branch builds. On
      <strong>Cloudflare Pages</strong> (branch previews are on by default), add to <code>window.KILN</code>:</p>
      <pre>preview: 'https://{branch}.&lt;project&gt;.pages.dev'</pre>
      <p class="kiln-dim"><strong>Netlify</strong>: <code>https://{branch}--&lt;site&gt;.netlify.app</code>
      (enable branch deploys). <code>{branch}</code> becomes the branch's URL-safe alias.</p>${done}`);
    return;
  }
  await saveDraft();               // existing flow: commits the staged edits to kiln-drafts
  if (state.pending.size) return;  // draft failed — saveDraft already said why; no stale link
  const url = previewUrl('kiln-drafts', cfg.preview);
  const m = modal(`<h3>Preview link</h3>
    <p class="kiln-dim">Saved as a draft. Nothing is live. Your host builds the preview in
    about a minute; the status line reports when it's up.</p>
    <p><a class="kiln-sug-preview-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a></p>
    <label id="kiln-prev-byhand" hidden>This browser did not let Kiln copy it. The link is selected here, to copy by hand:
      <input type="text" id="kiln-prev-url" readonly value="${escapeHtml(url)}"></label>
    <div class="kiln-modal-actions">
      <button class="kiln-btn-ghost" data-close>Close</button>
      <button class="kiln-btn-publish" id="kiln-prev-copy">Copy link</button>
    </div>`);
  m.querySelector('#kiln-prev-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); setStatus('Preview link copied', 'saved'); }
    catch {
      // No clipboard here: the link in a box of the dialog's own, selected, to
      // copy by hand. (It was the browser's grey box.)
      m.querySelector('#kiln-prev-byhand').hidden = false;
      const box = m.querySelector('#kiln-prev-url');
      box.focus();
      box.select();
    }
  };
  // The journal HEAD-probes the URL and announces when the branch build answers.
  journalAdd({ type: 'url', target: url, desc: 'Preview' });
}
