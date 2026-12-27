/**
 * The publish sheet: what is about to change, before it changes.
 *
 * Opens from every Publish control. Each unpublished edit is shown as before
 * and after in the page's own words, with a control to drop that one edit, a
 * line for a note that becomes the commit message, and warnings that do not
 * block. One primary action. On a phone it is a sheet along the bottom edge.
 *
 * Editor chrome only. main.js hands its seams in through openPublishSheet's
 * `deps`, the same pattern as palette.js, suggest.js and firstrun.js. Anything
 * that came from the page is written with textContent, never innerHTML.
 *
 * wordDiff, trimDiff, cleanNote, noteMessage, blockNames, blockChange,
 * listChanges, countChanges, plainText, imageSources, linkProblems,
 * itemWarnings and the preview setting are pure and exported for tests.
 */

import { PAGE_CONTROLS, SET_CHANGED_TEXT } from './set-sheet.js';

const NOTE_MAX = 140;
const NO_PREVIEW_KEY = 'kiln_publish_nopreview';
const PICTURES_ASKED = 4;

// ─── pure helpers ────────────────────────────────────────────────────────────

const words = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);

/**
 * Word-level difference between two texts: [{ t: 'same' | 'del' | 'ins', s }].
 * Common words at both ends are matched first, so a long text with one changed
 * word costs nothing; a middle too large to compare is shown as replaced whole.
 */
export function wordDiff(before, after, cap = 400) {
  const a = words(before), b = words(after);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const ma = a.slice(p, a.length - s), mb = b.slice(p, b.length - s);
  const out = [];
  const push = (t, w) => { const last = out[out.length - 1]; if (last && last.t === t) last.s += ' ' + w; else out.push({ t, s: w }); };
  for (const w of a.slice(0, p)) push('same', w);
  if (ma.length > cap || mb.length > cap) {
    for (const w of ma) push('del', w);
    for (const w of mb) push('ins', w);
  } else {
    // longest common subsequence over the middle
    const n = ma.length, m = mb.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = ma[i] === mb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (ma[i] === mb[j]) { push('same', ma[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) push('del', ma[i++]);
      else push('ins', mb[j++]);
    }
    while (i < n) push('del', ma[i++]);
    while (j < m) push('ins', mb[j++]);
  }
  for (const w of a.slice(a.length - s)) push('same', w);
  return out;
}

/** Shorten the unchanged stretches of a diff to a few words each side of a change. */
export function trimDiff(parts, keep = 6) {
  if (!parts.some(p => p.t !== 'same')) return parts;
  return parts.map((p, i) => {
    if (p.t !== 'same') return p;
    const w = p.s.split(' ');
    const first = i === 0, last = i === parts.length - 1;
    if (w.length <= keep * (first || last ? 1 : 2) + 1) return p;
    if (first) return { t: 'same', s: '… ' + w.slice(-keep).join(' ') };
    if (last) return { t: 'same', s: w.slice(0, keep).join(' ') + ' …' };
    return { t: 'same', s: w.slice(0, keep).join(' ') + ' … ' + w.slice(-keep).join(' ') };
  });
}

/**
 * The note as it may be stored: one line of plain text. Tags and control
 * characters are removed, runs of space collapsed, and the length capped.
 */
export function cleanNote(text, max = NOTE_MAX) {
  return String(text ?? '')
    .replace(/<(?=[a-z/!?])[^>]*>/gi, ' ')
    .split('').map(ch => (invisible(ch.charCodeAt(0)) ? ' ' : ch)).join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** The commit message for a note; '' when there is no note (the caller keeps its own). */
export function noteMessage(note) {
  const n = cleanNote(note);
  return n ? `${n} (via Kiln)` : '';
}

// Code points that take no space or steer the text: controls, zero-width marks,
// line and paragraph separators, direction overrides, the byte-order mark.
const INVISIBLE = [[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]];
function invisible(code) { return INVISIBLE.some(([from, to]) => code >= from && code <= to); }

const stripTags = (html) => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/\s+/g, ' ').trim();

/** A name for each block in a list: its heading if it has one, else its first words. */
export function blockNames(blocks) {
  return blocks.map(html => {
    const h = String(html).match(/<(h[1-6]|strong|b|figcaption|dt)\b[^>]*>([\s\S]*?)<\/\1>/i);
    const name = stripTags(h ? h[2] : html) || (/<img\b/i.test(html) ? 'a picture' : 'an empty block');
    return name.length > 48 ? name.slice(0, 45).trimEnd() + '…' : name;
  });
}

/** Which named blocks were added to or removed from a list, and whether the rest moved. */
export function blockChange(beforeNames, afterNames) {
  const count = (list) => { const m = new Map(); for (const n of list) m.set(n, (m.get(n) || 0) + 1); return m; };
  const A = count(beforeNames), B = count(afterNames);
  const added = [], removed = [];
  for (const [n, c] of B) for (let i = (A.get(n) || 0); i < c; i++) added.push(n);
  for (const [n, c] of A) for (let i = (B.get(n) || 0); i < c; i++) removed.push(n);
  const keptA = beforeNames.filter(n => B.has(n)), keptB = afterNames.filter(n => A.has(n));
  const moved = !added.length && !removed.length && keptA.join('\n') !== keptB.join('\n');
  return { added, removed, moved };
}

/** The words of a piece of HTML, as plain text on one line. */
export function plainText(html) {
  return stripTags(html);
}

/**
 * What changed in a list, block by block. `before` and `after` hold each
 * block's HTML, in order. A block written exactly as it was is unchanged. Of
 * the rest, two that are the same block edited (the same name, or at least
 * half of the same words) are one change; what is left over was added or
 * removed. So a price changed in one block is still said when another block
 * is added to the same list.
 * Returns { added: [name], removed: [name], moved, changed: [{ name, from, to, before, after }] }:
 * `from` and `to` are the block's places before and after, `before` and
 * `after` its words (the same when only a picture, an address or a tag changed).
 */
export function listChanges(before, after) {
  const namesA = blockNames(before), namesB = blockNames(after);
  const textA = before.map(stripTags), textB = after.map(stripTags);
  const was = new Map();   // a block's place after → its place before
  const used = new Set();
  const take = (j, i) => { was.set(j, i); used.add(i); };
  // written exactly as it was: where it was first, then wherever it went
  after.forEach((html, j) => { if (before[j] === html) take(j, j); });
  after.forEach((html, j) => {
    if (was.has(j)) return;
    const i = before.findIndex((b, k) => b === html && !used.has(k));
    if (i !== -1) take(j, i);
  });
  // the same block, edited
  const bag = (text) => new Set(words(text));
  const alike = (a, b) => { let both = 0; for (const w of a) if (b.has(w)) both++; const all = a.size + b.size - both; return all ? both / all : 1; };
  const changed = [];
  after.forEach((_, j) => {
    if (was.has(j)) return;
    let best = -1, score = 0;
    before.forEach((__, i) => {
      if (used.has(i)) return;
      const same = namesA[i] === namesB[j], near = alike(bag(textA[i]), bag(textB[j]));
      if (!same && near < 0.5) return;
      const sc = (same ? 2 : 0) + near - Math.abs(i - j) / 1000;
      if (best === -1 || sc > score) { best = i; score = sc; }
    });
    if (best === -1) return;
    take(j, best);
    changed.push({ name: namesB[j], from: best, to: j, before: textA[best], after: textB[j] });
  });
  const added = after.map((_, j) => j).filter(j => !was.has(j)).map(j => namesB[j]);
  const removed = before.map((_, i) => i).filter(i => !used.has(i)).map(i => namesA[i]);
  // the blocks that stayed, in the order they are in now: were they in that order before?
  const order = [...was.keys()].sort((a, b) => a - b).map(j => was.get(j));
  const moved = order.some((i, at) => at > 0 && i < order[at - 1]);
  return { added, removed, moved, changed };
}

/**
 * The number on every Publish control: how many things the sheet lists.
 * `items` are the sheet's rows, each with its `parts`; a row with nothing to
 * show for itself is still one thing, and a line that says more about the thing
 * above it (`beside`: a new picture's file name) is none.
 */
export function countChanges(items) {
  return items.reduce((n, item) => n + Math.max(1, (item.parts || []).filter(p => !p.beside).length), 0);
}

/** Every picture address in a piece of HTML, in order. */
export function imageSources(html) {
  const out = [];
  for (const m of String(html ?? '').matchAll(/<img\b[^>]*>/gi)) {
    const src = m[0].match(/\ssrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const alt = m[0].match(/\salt\s*=\s*("([^"]*)"|'([^']*)')/i);
    out.push({ src: src ? (src[2] ?? src[3] ?? src[4] ?? '') : '', alt: alt ? (alt[2] ?? alt[3] ?? '') : null });
  }
  return out;
}

/**
 * Links in a piece of HTML that go nowhere, or that need checking.
 * Returns [{ href, text, problem: 'empty' | 'anchor' | 'check', n }], `n` its place among the links:
 * empty = no address at all; anchor = "#name" (the caller checks the page has
 * it); check = an address on this site (the caller checks it exists).
 */
export function linkProblems(html, origin = '') {
  const out = [];
  let n = -1;
  for (const m of String(html ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    n++;
    const h = m[1].match(/\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = (h ? (h[2] ?? h[3] ?? h[4] ?? '') : '').replace(/&amp;/g, '&').trim();
    const text = stripTags(m[2]).slice(0, 40) || 'a link';
    if (!h && !/\sname\s*=|\sid\s*=/i.test(m[1])) { out.push({ href: '', text, problem: 'empty', n }); continue; }
    if (!h) continue;
    if (!href || href === '#' || /^javascript:/i.test(href)) out.push({ href, text, problem: 'empty', n });
    else if (href[0] === '#') out.push({ href, text, problem: 'anchor', n });
    else if (/^(mailto:|tel:|sms:|data:|blob:)/i.test(href)) continue;
    else if (/^(https?:)?\/\//i.test(href)) { if (origin && href.replace(/^\/\//, 'https://').startsWith(origin + '/')) out.push({ href, text, problem: 'check', n }); }
    else out.push({ href, text, problem: 'check', n });
  }
  return out;
}

/**
 * Warnings for one edit that can be told without the network. `item` is
 * { tag, afterText, images: [{ alt, n, file }] }. Returns [{ kind, text, n }]:
 * `n` is which picture of the part it is about.
 */
export function itemWarnings(item) {
  const out = [];
  if (/^h[1-6]$/i.test(item.tag || '') && !String(item.afterText ?? '').trim() && !(item.images || []).length) {
    out.push({ kind: 'empty-heading', text: 'This heading is empty.' });
  }
  const noAlt = (item.images || []).filter(i => i.changed !== false && !String(i.alt ?? '').trim());
  // A few are answered one by one, each named by its file; a whole gallery is one line.
  if (noAlt.length > PICTURES_ASKED) out.push({ kind: 'no-alt', text: `${noAlt.length} pictures have no description.` });
  else for (const i of noAlt) out.push({ kind: 'no-alt', text: noAlt.length > 1 && i.file ? `The picture ${i.file} has no description.` : 'This picture has no description.', n: i.n });
  return out;
}

/** "Publish without the preview", remembered in this browser. Off by default. */
export function previewOff(storage) {
  try { return storage.getItem(NO_PREVIEW_KEY) === '1'; } catch { return false; }
}
export function setPreviewOff(storage, off) {
  try { if (off) storage.setItem(NO_PREVIEW_KEY, '1'); else storage.removeItem(NO_PREVIEW_KEY); } catch { /* storage blocked: stays on */ }
}

// ─── the sheet ───────────────────────────────────────────────────────────────

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

function diffLine(label, parts, side) {
  const row = el('div', 'kiln-ps-line');
  row.append(el('span', 'kiln-ps-tag', label));
  const body = el('span', `kiln-ps-text kiln-ps-${side}`);
  const show = parts.filter(p => p.t === 'same' || p.t === (side === 'before' ? 'del' : 'ins'));
  if (!show.length) body.append(el('span', 'kiln-ps-none', '(empty)'));
  show.forEach((p, i) => {
    if (i) body.append(' ');
    body.append(p.t === 'same' ? document.createTextNode(p.s) : el(p.t === 'del' ? 'del' : 'ins', null, p.s));
  });
  row.append(body);
  return row;
}

function thumb(src, label) {
  const fig = el('figure', 'kiln-ps-thumb');
  if (src) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = src;
    img.addEventListener('error', () => { img.replaceWith(el('span', 'kiln-ps-nopic', 'No preview')); });
    fig.append(img);
  } else fig.append(el('span', 'kiln-ps-nopic', 'None'));
  fig.append(el('figcaption', null, label));
  return fig;
}

const SEE_PHONE = 'See it on a phone', PUT_AWAY = 'Hide the phone';
/** Open or put away the page as a phone shows it, drawn in `row` under its control `b`. */
async function showPhone(b, row, deps, id) {
  const open = row.querySelector('.kiln-ps-phone');
  if (open) { open.remove(); b.textContent = SEE_PHONE; b.setAttribute('aria-expanded', 'false'); return; }
  const box = el('div', 'kiln-ps-phone');
  row.append(box);
  b.textContent = PUT_AWAY;
  b.setAttribute('aria-expanded', 'true');
  if (!(await deps.phone.view(box, id)) && box.isConnected) box.append(el('span', 'kiln-ps-nophone', 'The page could not be shown here.'));
  if (box.isConnected) { box.classList.add('kiln-ps-phone--there'); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

/**
 * One warning: what is wrong, and what can be done about it here. `w.fixes` is
 * [{ label, run() }] for something one press settles, or
 * [{ label, ask: { label, placeholder }, run(text) }] for something that needs
 * an answer: the box for it opens in the same row. `w.phone` is something that
 * only shows on a phone: the row can show the page as a phone does.
 */
function warningRow(item, w, deps, rerender) {
  const row = el('div', 'kiln-ps-warn');
  const line = el('div', 'kiln-ps-warn-line');
  line.append(el('span', 'kiln-ps-warn-mark', '!'), el('span', 'kiln-ps-warn-text', w.text));
  row.append(line);
  const acts = el('div', 'kiln-ps-warn-acts');
  const button = (text, run) => { const b = el('button', 'kiln-ps-warn-go', text); b.type = 'button'; b.addEventListener('click', () => run(b)); acts.append(b); return b; };
  for (const fix of w.fixes || []) {
    if (!fix.ask) { button(fix.label, () => { fix.run(); rerender(item.id); }); continue; }
    button(fix.label, (b) => {
      const form = el('form', 'kiln-ps-fix'), label = el('label', null, fix.ask.label), input = el('input'), save = el('button', 'kiln-btn-publish', 'Save');
      input.type = 'text'; input.maxLength = 300; input.autocomplete = 'off'; input.placeholder = fix.ask.placeholder || '';
      save.type = 'submit';
      label.append(input);
      form.append(label, save);
      form.addEventListener('submit', (e) => { e.preventDefault(); const text = input.value.trim(); if (!text) { input.focus(); return; } fix.run(text); rerender(item.id); });
      b.remove();
      row.append(form);
      input.focus();
    });
  }
  if (w.phone && deps.phone) button(SEE_PHONE, (b) => showPhone(b, row, deps, item.id));
  else if (deps.jump) button('Show me', () => deps.jump(item, w));
  row.append(acts);
  return row;
}

function renderItem(item, deps, rerender) {
  const card = el('div', 'kiln-ps-item');
  card.dataset.id = item.id;
  const head = el('div', 'kiln-ps-head');
  head.append(el('strong', null, item.label));
  if (item.drop) {
    const drop = el('button', 'kiln-ps-drop', 'Discard this edit');
    drop.type = 'button';
    drop.setAttribute('aria-label', `Discard the edit to ${item.label}`);
    drop.title = 'This edit is taken off the page, and that part goes back to what it said before. Your other edits stay.';
    drop.addEventListener('click', () => { item.drop(); rerender(); });
    head.append(drop);
  }
  card.append(head);
  for (const part of item.parts) {
    if (part.type === 'text') {
      const parts = trimDiff(wordDiff(part.before, part.after));
      if (part.name) card.append(el('div', 'kiln-ps-sub', part.name));
      card.append(diffLine('Before', parts, 'before'), diffLine('After', parts, 'after'));
    } else if (part.type === 'image') {
      if (part.name) card.append(el('div', 'kiln-ps-sub', part.name));
      const pair = el('div', 'kiln-ps-pics');
      pair.append(thumb(part.before, 'Before'), el('span', 'kiln-ps-arrow', '→'), thumb(part.after, 'After'));
      card.append(pair);
    } else if (part.type === 'note') {
      card.append(el('div', `kiln-ps-note kiln-ps-note--${part.tone || 'plain'}`, part.text));
    }
  }
  for (const w of item.warnings || []) card.append(warningRow(item, w, deps, rerender));
  return card;
}

/**
 * Open the sheet.
 *
 * deps: {
 *   modal(html)            the editor's dialog helper
 *   items()                → [{ id, label, parts, warnings, drop?(), key? }] for what is unpublished now
 *   count()                → the number the Publish control shows
 *   label(n)               → the primary action's words ("Publish 3 edits", "Send for review")
 *   extra()                → a line for things with no row of their own (uploads), or ''
 *   checks(items, add)     optional: slow warnings; calls add(id, { kind, text }) as they arrive
 *   phone                  optional { view(box, id) }: the page with the edits as a phone shows it (phone-look.js)
 *   jump(item, warning)    close and take the person to the field
 *   publish(note)          do it; the sheet has already closed
 *   onChange()             the sheet opened, closed or lost an edit
 *   suggest                true for a suggest-only editor
 *   note                   optional: the line already typed under "What changed?" (a publish that was stopped)
 * }
 */
export function openPublishSheet(deps) {
  const m = deps.modal(`<h3 id="kiln-ps-title"></h3><p class="kiln-ps-lead" id="kiln-ps-lead" hidden></p><div id="kiln-ps-list"></div><div id="kiln-ps-whole"></div>
    <p class="kiln-ps-extra" id="kiln-ps-extra" hidden></p>
    <label class="kiln-ps-notefield"><span>What changed?</span>
      <input type="text" id="kiln-ps-note" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="${deps.suggest ? 'A line for the person who reviews it' : 'Optional. Saved with this change.'}"></label>
    <div class="kiln-modal-actions kiln-ps-actions">
      ${deps.phone ? `<button class="kiln-ps-seephone" id="kiln-pubsheet-phone" type="button" aria-expanded="false">${SEE_PHONE}</button>` : ''}
      <button class="kiln-btn-ghost" data-close type="button">Cancel</button>
      <button class="kiln-btn-publish" id="kiln-pubsheet-go" type="button"></button>
    </div>`);
  m.classList.add('kiln-pubsheet');
  const card = m.querySelector('.kiln-modal-card');
  card.setAttribute('aria-labelledby', 'kiln-ps-title');
  const list = m.querySelector('#kiln-ps-list');
  const go = m.querySelector('#kiln-pubsheet-go');
  const note = m.querySelector('#kiln-ps-note');
  if (deps.note) note.value = cleanNote(deps.note);
  const late = new Map();   // id → warnings that arrived after the first draw

  const render = () => {
    const items = deps.items();
    const n = deps.count();
    // A line above the rows that keeps the sheet open by itself: a whole-page
    // restore may change no part that has a row (restore-page.js).
    const lead = deps.lead?.() || '';
    if (!items.length && !n && !lead) { m.querySelector('[data-close]').click(); return; }
    const ld = m.querySelector('#kiln-ps-lead');
    if (ld) { ld.textContent = lead; ld.hidden = !lead; }
    m.querySelector('#kiln-ps-title').textContent = deps.suggest ? `Send ${n} change${n === 1 ? '' : 's'} for review` : (n ? `${n} change${n === 1 ? '' : 's'} to publish` : 'Ready to publish');
    go.textContent = deps.label(n);
    list.textContent = '';
    for (const item of items) {
      const all = [...(item.warnings || []), ...(late.get(item.id) || [])];
      list.append(renderItem({ ...item, warnings: all }, deps, (fixed) => {
        // Something in this part was just put right: what was found out about it late is looked at again.
        if (fixed) late.delete(fixed);
        const place = list.scrollTop, now = render();
        list.scrollTop = place;
        if (fixed && now) {
          look(now.filter(i => i.id === fixed));
          // The control that was pressed is gone: the keyboard goes on from the next warning, or from the main button.
          const cards = [...list.querySelectorAll('.kiln-ps-item')], at = cards.findIndex(c => c.dataset.id === fixed);
          (cards.slice(Math.max(at, 0)).flatMap(c => [...c.querySelectorAll('.kiln-ps-warn-go')])[0] || go).focus({ preventScroll: true });
        }
        deps.onChange?.();
      }));
    }
    const extra = deps.extra?.() || '';
    const ex = m.querySelector('#kiln-ps-extra');
    ex.textContent = extra;
    ex.hidden = !extra;
    return items;
  };
  const look = (items) => deps.checks?.(items, (id, w) => {
    if (!m.isConnected) return;
    const have = late.get(id) || [];
    if (have.some(x => x.text === w.text)) return;
    late.set(id, [...have, w]);
    // Not under somebody who is typing an answer or looking at the phone: the row waits for the next drawing.
    if (!list.querySelector('.kiln-ps-fix, .kiln-ps-phone')) render();
  });
  const items = render();
  if (!m.isConnected) return null;
  look(items || []);

  const publish = () => {
    if (go.disabled) return;
    const text = cleanNote(note.value);
    m.querySelector('[data-close]').click();
    deps.publish(text);
  };
  go.addEventListener('click', publish);
  const see = m.querySelector('#kiln-pubsheet-phone');
  // The phone takes the place of the list while it is shown: there is not room for both.
  see?.addEventListener('click', () => { const whole = m.querySelector('#kiln-ps-whole'); list.hidden = !whole.firstChild; showPhone(see, whole, deps, null); });
  m.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); publish(); }
  });
  // Tell the caller when the sheet goes away, however it was closed.
  new MutationObserver((_, mo) => { if (!m.isConnected) { mo.disconnect(); deps.onChange?.(); } })
    .observe(document.body, { childList: true });
  go.focus({ preventScroll: true });
  deps.onChange?.();
  return m;
}

/**
 * The sheet for the edits waiting on several pages ("Waiting on other pages"),
 * grouped by page, this page first. A sibling of openPublishSheet, which stays
 * the sheet of a one-page publish. It stays open while the set is sent and
 * shows where it is.
 *
 * deps: {
 *   modal(html)
 *   said            optional { text, next? }: a sentence to show at once, with the
 *                     main button's next step ({ label, run }), as ui.stop gives
 *   groups()        → [{ id, title, address, ago, here, own, gone, items, open?(), drop?() }]
 *                     `items` as openPublishSheet's; `own` says this page is
 *                     published from the page itself; drop() asks first and
 *                     resolves true when the page's changes were dropped
 *   label()         → the main button's words ("Publish 7 edits on 3 pages"), '' when nothing can go
 *   limit()         → a line that holds the set back (an invited editor's limit), or ''
 *   only()          → true when "Only this page" is offered
 *   publishAll(note, ui)   ui: { step(text), stop(text, next?: { label, run(note, ui) }) }; resolves true when done
 *   onlyThis(note)  today's one-page publish; the sheet has closed
 *   note            optional: a line already typed
 * }
 */
/**
 * The set sheet's title: "2 changes on 2 pages", each waiting change once.
 * This page counts as its own Publish button does (countChanges); a page that
 * is not open counts one change per row, as "Publish all" does (one per part),
 * a held-back change included: it is still waiting.
 */
export function setSheetTitle(groups) {
  const edits = (groups || []).reduce((n, g) => n + (g.here ? countChanges(g.items || []) : (g.items || []).length), 0);
  const pages = (groups || []).length;
  return `${edits} change${edits === 1 ? '' : 's'} on ${pages} page${pages === 1 ? '' : 's'}`;
}

export function openSetSheet(deps) {
  const m = deps.modal(`<h3 id="kiln-ss-title"></h3><div id="kiln-ss-list"></div>
    <p class="kiln-ps-extra" id="kiln-ss-say" role="status" hidden></p>
    <label class="kiln-ps-notefield"><span>What changed?</span>
      <input type="text" id="kiln-ss-note" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="Optional. Saved with this change."></label>
    <div class="kiln-modal-actions kiln-ps-actions">
      <button class="kiln-btn-ghost" data-close type="button">Cancel</button>
      <button class="kiln-btn-ghost" id="kiln-ss-only" type="button" style="display:none">Only this page</button>
      <button class="kiln-btn-publish" id="kiln-ss-go" type="button"></button>
    </div>`);
  m.classList.add('kiln-pubsheet', 'kiln-setsheet');
  m.querySelector('.kiln-modal-card').setAttribute('aria-labelledby', 'kiln-ss-title');
  const list = m.querySelector('#kiln-ss-list');
  const go = m.querySelector('#kiln-ss-go');
  const only = m.querySelector('#kiln-ss-only');
  const note = m.querySelector('#kiln-ss-note');
  const say = m.querySelector('#kiln-ss-say');
  if (deps.note) note.value = cleanNote(deps.note);
  let busy = false, next = null, shown = null;
  // While the set is being sent nothing puts the sheet away: Cancel and ✕ are dimmed, and a click outside or Escape does nothing (main.js modal).
  const shut = [m.querySelector('.kiln-modal-actions [data-close]'), m.querySelector('.kiln-modal-x')].filter(Boolean);
  const sending = (on) => {
    busy = on;
    for (const b of [go, only, ...shut]) b.disabled = on;
    if (on) m.dataset.busy = '1'; else delete m.dataset.busy;
  };
  const tell = (text) => { say.textContent = text || ''; say.hidden = !text; };

  const render = () => {
    const groups = deps.groups();
    if (!groups.length) { m.querySelector('[data-close]').click(); return; }
    shown = deps.seen ? deps.seen() : null;
    m.querySelector('#kiln-ss-title').textContent = setSheetTitle(groups);
    list.textContent = '';
    for (const g of groups) {
      const box = el('section', 'kiln-ss-page');
      box.dataset.page = g.id;
      const head = el('div', 'kiln-ss-head');
      const who = el('div', 'kiln-ss-who');
      const name = el('strong', null, g.title || g.address || 'A page');
      name.setAttribute('role', 'heading');
      name.setAttribute('aria-level', '4');
      who.append(name);
      const facts = [g.address, g.ago].filter(Boolean).join(' · ');
      if (facts) who.append(el('span', 'kiln-ss-facts', facts));
      head.append(who);
      const ctl = el('div', 'kiln-ss-ctl');
      if (g.open) { const b = el('button', 'kiln-ps-drop', PAGE_CONTROLS.open); b.type = 'button'; b.addEventListener('click', () => g.open()); ctl.append(b); }
      if (g.drop) {
        const b = el('button', 'kiln-ps-drop', PAGE_CONTROLS.drop);
        b.type = 'button';
        b.addEventListener('click', async () => { if (busy) return; if (await g.drop()) render(); });
        ctl.append(b);
      }
      head.append(ctl);
      box.append(head);
      if (g.own) box.append(el('div', 'kiln-ps-note', `${g.own}. Use “Only this page” for it.`));
      if (g.gone) box.append(el('div', 'kiln-ps-note kiln-ps-note--remove', g.gone));
      for (const item of g.items) box.append(renderItem(item, {}, () => { if (!busy) render(); }));
      list.append(box);
    }
    const limit = deps.limit?.() || '';
    if (!busy && !next) tell(limit);
    go.textContent = next ? next.label : deps.label();
    go.style.display = go.textContent ? '' : 'none';
    only.style.display = deps.only?.() ? '' : 'none';
    return groups;
  };
  if (!render() || !m.isConnected) return null;

  const ui = {
    step: (text) => tell(text),
    stop: (text, after = null) => {
      sending(false); next = after;
      if (m.isConnected) render();
      tell(text);   // after the drawing, which writes the limit's line in the same place
    },
  };
  // Opened to say why a set sent at once could not go ("Publish without the preview"): the sentence, and the way on.
  if (deps.said) ui.stop(deps.said.text, deps.said.next || null);
  go.addEventListener('click', async () => {
    if (busy || go.disabled) return;
    // What is waiting is read again at the press: an edit another tab added, changed or sent since the list
    // was drawn is shown first, and nothing goes until the person presses again.
    if (deps.seen && deps.seen() !== shown) { next = null; if (!render() || !m.isConnected) return; tell(SET_CHANGED_TEXT); return; }
    sending(true);
    const run = next ? next.run : deps.publishAll;
    next = null;
    let done = false;
    try { done = await run(cleanNote(note.value), ui); }
    finally { if (busy) sending(false); }
    if (done && m.isConnected) m.querySelector('.kiln-modal-actions [data-close]').click();
  });
  only.addEventListener('click', () => {
    if (busy) return;
    const text = cleanNote(note.value);
    m.querySelector('[data-close]').click();
    deps.onlyThis(text);
  });
  go.focus({ preventScroll: true });
  return m;
}

export function publishSheetCss(mobileMq) {
  return `
.kiln-pubsheet .kiln-modal-card{max-width:560px}
.kiln-pubsheet .kiln-modal-body{display:flex;flex-direction:column;padding:22px 22px 0}
.kiln-pubsheet h3{margin-bottom:12px}
#kiln-ps-list{display:flex;flex-direction:column;gap:10px;overflow-y:auto;min-height:0;flex:1 1 auto;margin:0 -6px;padding:0 6px 2px}
.kiln-ps-item{border:1.5px solid #e9ebef;border-radius:12px;padding:11px 12px 12px;background:#fff}
.kiln-ps-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 7px}
.kiln-ps-head strong{font:600 13px/1.3 var(--kiln-font);color:#1c1c28;overflow-wrap:anywhere;text-transform:capitalize}
.kiln-ps-drop{flex:none;background:none;border:1px solid #e5e7eb;border-radius:999px;color:#6b7280;font:600 11.5px var(--kiln-font);
  padding:4px 11px;cursor:pointer}
.kiln-ps-drop:hover,.kiln-ps-drop:focus-visible{color:#b91c1c;border-color:#fca5a5;background:#fef2f2;outline:none}
.kiln-ps-sub{font:600 11.5px var(--kiln-font);color:#6b7280;margin:8px 0 3px}
.kiln-ps-line{display:grid;grid-template-columns:46px 1fr;gap:8px;align-items:baseline;margin:3px 0}
.kiln-ps-tag{font:600 9.5px var(--kiln-font);letter-spacing:.08em;text-transform:uppercase;color:#6b7280}
.kiln-ps-text{font:13.5px/1.5 var(--kiln-font);overflow-wrap:anywhere}
.kiln-ps-before{color:#6b7280}
.kiln-ps-after{color:#111827}
.kiln-ps-text del{background:#fee2e2;color:#991b1b;text-decoration:line-through;border-radius:4px;padding:0 3px}
.kiln-ps-text ins{background:#dcfce7;color:#14532d;text-decoration:none;font-weight:600;border-radius:4px;padding:0 3px}
.kiln-ps-none{color:#6b7280;font-style:italic}
.kiln-ps-pics{display:flex;align-items:center;gap:12px;margin:4px 0 2px}
.kiln-ps-thumb{margin:0;display:flex;flex-direction:column;align-items:center;gap:4px}
.kiln-ps-thumb img,.kiln-ps-nopic{width:84px;height:64px;border-radius:9px;object-fit:cover;background:#f3f4f6;border:1px solid #e5e7eb;display:block}
.kiln-ps-nopic{display:flex;align-items:center;justify-content:center;font:11px var(--kiln-font);color:#4b5563}
.kiln-ps-thumb figcaption{font:600 9.5px var(--kiln-font);letter-spacing:.08em;text-transform:uppercase;color:#6b7280}
.kiln-ps-arrow{color:#6b7280;font-size:16px;margin-bottom:16px}
.kiln-ps-note{font:13px/1.45 var(--kiln-font);color:#374151;margin:3px 0}
.kiln-ps-note--add{color:#14532d}
.kiln-ps-note--remove{color:#991b1b}
.kiln-ps-warn{margin:9px 0 0;padding:8px 10px;border-radius:9px;background:#fffbeb;border:1px solid #fde68a;color:#78350f;font:12.5px/1.4 var(--kiln-font)}
.kiln-ps-warn-line{display:flex;align-items:flex-start;gap:8px}
.kiln-ps-warn-text{min-width:0;overflow-wrap:anywhere}
.kiln-ps-warn-mark{flex:none;width:16px;height:16px;border-radius:50%;background:#f59e0b;color:#fff;font:700 11px/16px var(--kiln-font);text-align:center;margin-top:1px}
.kiln-ps-warn-acts{display:flex;flex-wrap:wrap;gap:4px 14px;margin:4px 0 0 24px}
.kiln-ps-warn-go{border:0;background:none;padding:3px 0;color:inherit;font:600 12.5px/1.4 var(--kiln-font);text-decoration:underline;text-underline-offset:2px;cursor:pointer;text-align:left;overflow-wrap:anywhere}
.kiln-ps-warn-go:hover{color:#451a03}
.kiln-ps-warn-go:focus-visible{outline:2px solid #b45309;outline-offset:2px;border-radius:4px}
.kiln-ps-fix{display:flex;align-items:flex-end;gap:8px;margin:6px 0 2px 24px}
.kiln-ps-fix label{flex:1 1 auto;min-width:0;margin:0;font:600 12px var(--kiln-font);color:#78350f}
.kiln-ps-fix input{display:block;width:100%;margin-top:4px;font-weight:400}
.kiln-ps-fix button{flex:none;padding:8px 14px}
#kiln-ps-list[hidden]{display:none}
.kiln-ps-phone{position:relative;width:390px;max-width:100%;height:min(460px,52vh);margin:10px auto 4px;border:8px solid #1c1c28;border-radius:28px;background:#fff;overflow:hidden;box-sizing:content-box}
.kiln-ps-phone iframe{display:block;width:390px;height:100%;border:0;opacity:0}
.kiln-ps-phone--there iframe{opacity:1}
.kiln-ps-nophone{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:20px;text-align:center;font:13px/1.45 var(--kiln-font);color:#4b5563}
.kiln-pubsheet .kiln-ps-seephone{margin-right:auto;border:0;background:none;padding:6px 0;color:#4f46e5;font:600 13px var(--kiln-font);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.kiln-pubsheet .kiln-ps-seephone:focus-visible{outline:2px solid #4f46e5;outline-offset:3px;border-radius:4px}
.kiln-ps-extra{margin:10px 0 0;font:12.5px var(--kiln-font);color:#6b7280}
.kiln-ps-lead{margin:0 0 10px;font:13px var(--kiln-font);color:#374151}
.kiln-pubsheet .kiln-ps-notefield{margin:14px 0 0;font:600 12px var(--kiln-font);color:#4b5563}
.kiln-pubsheet .kiln-ps-notefield input{font-weight:400}
.kiln-pubsheet .kiln-ps-actions{margin:14px -22px 0;padding:12px 22px;border-top:1px solid #eef0f3;background:#fafafb}
.kiln-pubsheet #kiln-pubsheet-go{min-width:150px;padding:9px 18px;font-size:14px}
#kiln-ss-list{display:flex;flex-direction:column;gap:14px;overflow-y:auto;min-height:0;flex:1 1 auto;margin:0 -6px;padding:0 6px 2px}
.kiln-ss-page{display:flex;flex-direction:column;gap:8px;padding:0 0 14px;border-bottom:1px solid #eef0f3}
.kiln-ss-page:last-child{border-bottom:0}
.kiln-ss-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.kiln-ss-who{display:flex;flex-direction:column;gap:2px;min-width:0}
.kiln-ss-who strong{font:600 15px/1.35 var(--kiln-font);color:#1c1c28;overflow-wrap:anywhere}
.kiln-ss-facts{font:12px var(--kiln-font);color:#6b7280;overflow-wrap:anywhere}
.kiln-ss-ctl{display:flex;gap:6px;flex:none}
.kiln-setsheet #kiln-ss-go{min-width:150px;padding:9px 18px;font-size:14px}
.kiln-setsheet #kiln-ss-only:disabled,.kiln-setsheet .kiln-modal-actions [data-close]:disabled,.kiln-setsheet .kiln-modal-x:disabled{opacity:.5;cursor:default}
/* The first-visit guide points at the button from above: leave it a strip of its own. */
.kiln-pubsheet.kiln-guided .kiln-ps-notefield{margin-bottom:56px}
@media ${mobileMq}{
#kiln-modal.kiln-pubsheet{align-items:flex-end;padding-top:0}
.kiln-pubsheet .kiln-modal-card{width:100%;max-width:none;border-radius:18px 18px 0 0;max-height:88vh;max-height:88dvh}
.kiln-pubsheet .kiln-modal-body{padding:18px 16px 0}
.kiln-pubsheet .kiln-ps-actions{margin:12px -16px 0;padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px))}
.kiln-pubsheet .kiln-ps-actions button{min-height:46px;font-size:15px}
.kiln-pubsheet .kiln-ps-actions .kiln-btn-ghost{flex:0 0 auto;padding:0 18px}
.kiln-pubsheet #kiln-pubsheet-go{flex:1 1 auto}
/* Three buttons do not fit one row on a phone: the main one takes a row of its own, under the other two. */
.kiln-setsheet .kiln-ps-actions{flex-wrap:wrap}
.kiln-setsheet .kiln-ps-actions .kiln-btn-ghost{flex:1 1 0}
.kiln-setsheet #kiln-ss-go{flex:1 1 100%;min-width:0}
.kiln-ss-head{flex-wrap:wrap}
.kiln-pubsheet .kiln-ps-notefield input{font-size:16px}
.kiln-ps-drop{min-height:34px;padding:4px 14px;font-size:12.5px}
.kiln-ps-warn-acts{gap:2px 18px}
.kiln-ps-warn-go{min-height:40px;padding:8px 0}
.kiln-ps-fix{margin-left:0}
.kiln-ps-fix input{font-size:16px}
.kiln-ps-fix button{min-height:44px}
}`;
}
