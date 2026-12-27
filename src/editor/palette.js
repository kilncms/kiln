/**
 * ⌘K command palette: jump to pages and fields, run menu actions, and search
 * text across the whole site. Editor chrome only — main.js hands its seams in
 * via initPalette(deps) (no circular import), and everything else initializes
 * lazily on open.
 */

import { readableName } from './names.js';
import { pageKey } from './site-pages.js';

const ACTIONS = [
  { id: 'kiln-publish', label: 'Publish' },
  { id: 'kiln-history', label: 'History & restore' },
  { id: 'kiln-findreplace', label: 'Find & replace' },
  { id: 'kiln-newpost', label: 'New post or page' },
  { id: 'kiln-menu', label: 'Site menu' },
  { id: 'kiln-siteicon', label: 'Site icon: the small picture in a browser’s tab' },
  { id: 'kiln-sitenotice', label: 'Notice on every page' },
  { id: 'kiln-pagesettings', label: 'Page settings' },
  { id: 'kiln-makeblock', label: 'Make text or images editable' },
  // `says`: what this person can add is in the button's own title.
  { id: 'kiln-addsection', label: 'Add a section', says: true },
  { id: 'kiln-suggestions', label: 'Suggestions' },
  { id: 'kiln-mysuggestions', label: 'My suggestions' },
  { id: 'kiln-comments', label: 'Comments' },
  { id: 'kiln-invite', label: 'People & access' },
  { id: 'kiln-settings', label: 'Settings' },
  { id: 'kiln-help', label: 'Help' },
  { id: 'kiln-online', label: 'Who’s online' },
];

let deps = null;
let wrap = null, input = null, listEl = null;
let items = [];          // selectable rows, in render order
let sel = 0;
let viewMode = 'list';   // 'list' | 'search'
let debTimer = null;
let renderedQ = '';
let searchToken = 0;     // bumped on re-render/close — abandons an in-flight search
let pages = null;        // scope-filtered repo paths (loaded once per page load); on a generated site, the addresses of its real pages
let pagesPromise = null;
/** A site a generator builds: its pages are addresses on the built site, not files in the repository (site-pages.js). */
const generated = () => !!(deps.generated && deps.generated());
const isHere = (p) => (generated() ? pageKey(p) === pageKey(location.pathname) : p === deps.state.page?.path);
const fileCache = new Map();   // repo path → { flat, title } — session-lived, like histCache

export function initPalette(d) {
  if (deps) return;
  deps = d;
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'k' && e.key !== 'K') || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (!isOpen()) {
      if (deps.state.active) return;   // mid inline edit — ⌘K must not steal the field
      const t = document.activeElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    }
    e.preventDefault();
    if (isOpen()) closePalette(); else openPalette();
  });
}

function isOpen() { return !!wrap && wrap.isConnected; }

function closePalette() {
  searchToken++;
  wrap?.querySelector('[data-close]')?.click();   // through modal()'s close, so its key trap unhooks
  wrap = null;
}

export function openPalette() {
  if (!deps) return;
  if (isOpen()) { closePalette(); return; }
  wrap = deps.modal(`<div class="kiln-palette">
    <input id="kiln-pal-q" class="kiln-pal-input" type="text" placeholder="Jump to a page, section, or action, or search the site…"
      autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search and jump">
    <div id="kiln-pal-list" class="kiln-pal-list" role="listbox"></div>
    <div class="kiln-pal-foot kiln-keys-only">↑↓ choose · ↵ open · esc close</div></div>`);
  wrap.classList.add('kiln-palette-wrap');
  input = wrap.querySelector('#kiln-pal-q');
  listEl = wrap.querySelector('#kiln-pal-list');
  input.addEventListener('input', () => { clearTimeout(debTimer); debTimer = setTimeout(render, 120); });
  input.addEventListener('keydown', onInputKey);
  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('[data-i]');
    if (row) runItem(+row.dataset.i);
  });
  listEl.addEventListener('pointermove', (e) => {
    const row = e.target.closest('[data-i]');
    if (row && +row.dataset.i !== sel) { sel = +row.dataset.i; paintSel(); }
  });
  sitePages();   // warm the page list; re-renders when it lands
  render();
}

function onInputKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!items.length) return;
    sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
    paintSel();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (input.value.trim() !== renderedQ) render();   // flush a pending debounce first
    runItem(sel);
  }
}

function runItem(i) {
  clearTimeout(debTimer);   // a pending re-render must not wipe what we're acting on
  const it = items[i];
  if (!it) return;
  if (it.keep) { it.run(); return; }   // the "search site text" row stays in the palette
  closePalette();
  it.run();
}

function paintSel() {
  listEl.querySelectorAll('.kiln-pal-item').forEach((el) => {
    const on = +el.dataset.i === sel;
    el.classList.toggle('kiln-pal-on', on);
    el.setAttribute('aria-selected', on);
    if (on) el.scrollIntoView({ block: 'nearest' });
  });
}

/**
 * Whether what was typed is the beginnings of a name's words, in order: "hp"
 * and "hpic" for "Hero picture", "fr" for "Find & replace". Returns a small
 * score, or -1. Letters from the middle of a word do not count: picked out
 * letter by letter, "sale" is in "Shirts headline" and in most other names.
 */
function initials(q, name) {
  const parts = String(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const want = q.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!want) return -1;
  const from = (at, w) => {
    if (at === want.length) return true;
    for (let i = w; i < parts.length; i++) {
      for (let k = 1; k <= parts[i].length && at + k <= want.length && parts[i].slice(0, k) === want.slice(at, at + k); k++) {
        if (from(at + k, i + 1)) return true;
      }
    }
    return false;
  };
  return from(0, 0) ? 10 - String(name).length / 50 : -1;
}

/** What was typed, looked for whatever its capitals. In the text itself: a lower-case copy is longer where it holds an İ. */
const asTyped = (q) => new RegExp(String(q).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'giu');
const placeOf = (q, text) => asTyped(q).exec(text)?.index ?? -1;

/**
 * How well a row answers what was typed, or -1. The typed words found as
 * they stand anywhere in the row (its name, its key, all of its text) come
 * first. Failing that, the first letters of the words of its short name.
 * Nothing looser: a row is listed because it holds what was typed.
 */
export function rowScore(q, row) {
  const at = placeOf(q, String(row.text));
  if (at !== -1) return 1000 - Math.min(at, 500);
  return initials(q, row.name);
}

/** The words around a find: `at` and `length` say where it is in `text`. */
export function snippetAt(text, at, length, each = 20) {
  let a = Math.max(0, at - each), b = Math.min(text.length, at + length + each);
  // whole words at both ends
  while (a > 0 && text[a - 1] !== ' ') a--;
  while (b < text.length && text[b] !== ' ') b++;
  return (a > 0 ? '…' : '') + text.slice(a, b).trim() + (b < text.length ? '…' : '');
}

/**
 * A site with no repository to read (try-out mode): its pages are the ones
 * this page links to on the same site. `links` are { href, text } with full
 * addresses; `here` is this page's path. Returns [{ url, title }], this page
 * first.
 */
export function pagesFromLinks(links, origin, here) {
  const out = [{ url: here, title: 'this page' }], seen = new Set([here]);
  for (const l of links) {
    let u;
    try { u = new URL(l.href); } catch { continue; }
    if (u.origin !== origin || !/^https?:$/.test(u.protocol)) continue;
    const path = u.pathname;
    if (seen.has(path) || /\/kiln(\.html)?\/?$/.test(path) || /\.(?!html?$)[a-z0-9]{2,5}$/i.test(path)) continue;
    seen.add(path);
    out.push({ url: path, title: String(l.text || '').replace(/\s+/g, ' ').trim() });
  }
  return out;
}

function matchSort(q, rows) {
  if (!q) return rows;
  return rows.map(r => ({ r, s: rowScore(q, r) })).filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s).map(x => x.r);
}

/**
 * After the pages that are there, the way to the ones that are not
 * (deleted-pages.js), for whoever may bring one back. Listed with nothing
 * typed and for words that ask for it; when no page is what was typed it
 * comes last, since the page looked for may be a deleted one.
 */
const GONE = { name: 'Deleted pages', text: 'Deleted pages, removed pages: bring back, restore, recover, undelete, trash', hint: 'bring one back' };
/** The whole site back to an earlier day (whole-site.js), for the same people. */
const EARLIER = { name: 'The whole site, back to an earlier day', text: 'The whole site back to an earlier day: restore everything, roll back, rewind, undo all, earlier version', hint: 'look first' };
/** The check of the whole site (site-check.js), for the same people. */
const CHECK = { name: 'Check the whole site', text: 'Check the whole site: broken links, dead links, missing pictures, descriptions, titles, search engines, Google, SEO', hint: 'links, pictures, Google' };
/** Do the typed words ask for it? From the start of a word only: "cover" is a part of the page, not "recover". */
const asksFor = (row, q) => {
  const typed = q.trim().toLowerCase(), text = row.text.toLowerCase();
  return text.split(/[^a-z]+/).some(w => w && w.startsWith(typed)) || (typed.includes(' ') && text.includes(typed));
};
export const asksForDeleted = (q) => asksFor(GONE, q);
const waysBack = () => (generated() ? [] : [deps.openDeleted && { ...GONE, run: deps.openDeleted }, deps.openWholeSite && { ...EARLIER, run: deps.openWholeSite }, deps.openSiteCheck && { ...CHECK, run: deps.openSiteCheck }].filter(Boolean));

/** The list of pages is read again the next time it is opened: a page was brought back. */
export function forgetPages() { pagesPromise = null; }

/** Menu actions the signed-in user can see right now (gating stays single-sourced on the buttons). */
function actionRows() {
  const rows = [];
  for (const a of ACTIONS) {
    const el = document.getElementById(a.id);
    if (!el || el.disabled || getComputedStyle(el).display === 'none') continue;
    const label = (a.says && el.title) || a.label;
    rows.push({ name: label, text: label, run: () => el.click() });
  }
  return rows;
}

function pageRows() {
  if (!pages) return [];
  if (!deps.state.gh) {
    // No repository to list (try-out mode): the pages this one links to.
    return linked().map((p) => {
      const cur = p.url === location.pathname;
      return { name: p.url, text: `${p.url} ${p.title}`, hint: cur ? 'this page' : p.title, run: cur ? () => {} : () => { location.href = p.url; } };
    });
  }
  return pages.map((p) => {
    const cur = isHere(p);
    const title = fileCache.get(p)?.title || '';
    return { name: pageUrl(p), text: `${p} ${pageUrl(p)} ${title}`, hint: cur ? 'this page' : title,
      run: cur ? () => {} : () => { location.href = encodeURI(pageUrl(p)); } };
  });
}

function fieldRows() {
  if (deps.mode === 'editor' && !deps.pageInScope()) return [];
  const rows = [], seen = new Set();
  for (const el of document.querySelectorAll('[data-cms],[data-cms-repeat]')) {
    const key = el.getAttribute('data-cms') || el.getAttribute('data-cms-repeat');
    if (!key || seen.has(key)) continue;
    if (el.hasAttribute('data-cms') && el.closest('[data-cms-repeat]')) continue;   // reached via its container
    if (!deps.keyInScope(key)) continue;
    seen.add(key);
    // All of its words can be searched, not only the first few: a list is long.
    const full = wordsOf(el);
    let snip = full.slice(0, 42);
    if (!snip && el.tagName === 'IMG') snip = el.getAttribute('alt') || '(image)';
    const name = readableName(key);
    rows.push({ name, text: `${name} ${key} ${full}`, full, el, hint: snip, run: () => flashTo(el) });
  }
  // What can be edited on a generated page: the fields that come from content files.
  for (const f of (deps.sourceFieldRows ? deps.sourceFieldRows() : [])) {
    const snip = (f.el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 42);
    rows.push({ name: f.name, text: `${f.name} ${snip}`, hint: snip, run: () => flashTo(f.el) });
  }
  return rows;
}

/** A part's words, piece by piece with a space between (a name, a price and a line of text are three things), the editor's own buttons left out. */
function wordsOf(el) {
  const out = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.nodeValue.replace(/\s+/g, ' ').trim();
    if (text && !node.parentElement.closest('.kiln-item-ctl, .kiln-ctl-cell, .kiln-repeat-add')) out.push(text);
  }
  return out.join(' ').slice(0, 20000);
}

/** The pages this page links to (try-out mode). */
function linked() {
  // (a link's words without the editor's own buttons on it, and not a whole card's worth of them)
  const links = [...document.querySelectorAll('a[href]')].filter(a => !a.closest(deps.chrome || '#kiln-fab-wrap'))
    .map(a => ({ href: a.href, text: wordsOf(a).length <= 60 ? wordsOf(a) : (a.getAttribute('aria-label') || a.getAttribute('title') || '') }));
  return pagesFromLinks(links, location.origin, location.pathname);
}

/**
 * A row whose words hold what was typed says so: its hint is the words
 * around the find, and choosing it goes to the smallest part that holds them
 * (one card of a list, not the top of the list).
 */
function found(q, row) {
  if (!q || !row.full) return row;
  const at = placeOf(q, row.full);
  if (at === -1) return row;
  const inside = [...row.el.querySelectorAll('[data-cms], .kiln-repeat-item')]
    .filter(n => (n.textContent || '').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.textContent.length - b.textContent.length)[0];
  return { ...row, hint: snippetAt(row.full, at, q.length), run: () => flashTo(inside || row.el) };
}

/**
 * Words on this page that are in no editable part (the site's own menu, a
 * footer, a part nobody marked): found too, and said to be what they are.
 */
function elsewhereRows(q) {
  if (q.length < 3) return [];
  const rows = [], seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node && rows.length < 5; node = walk.nextNode()) {
    const at = placeOf(q, node.nodeValue);
    const el = node.parentElement;
    if (at === -1 || !el || seen.has(el) || el.closest(`script, style, noscript, [data-cms], [data-cms-repeat], [data-kiln-source], ${deps.chrome || '#kiln-fab-wrap'}`)) continue;
    if (!el.getClientRects().length) continue;   // not shown
    seen.add(el);
    const text = node.nodeValue.replace(/\s+/g, ' ');
    rows.push({ name: snippetAt(text, Math.max(0, placeOf(q, text)), q.length), text, hint: 'not editable here',
      run: () => { flashTo(el); deps.setStatus('These words are in a part of the page that is not set up to be changed here.', 'idle', { hold: 7000 }); } });
  }
  return rows;
}

function render() {
  if (!isOpen()) return;
  clearTimeout(debTimer);
  viewMode = 'list';
  searchToken++;
  const q = renderedQ = input.value.trim();
  items = [];
  let html = '';
  const add = (sec, rows) => {
    if (!rows.length) return;
    html += `<div class="kiln-pal-sec">${sec}</div>`;
    for (const r of rows) {
      items.push(r);
      html += `<button type="button" class="kiln-pal-item" role="option" data-i="${items.length - 1}">`
        + `<span class="kiln-pal-name">${deps.escapeHtml(r.name)}</span>`
        + (r.hint ? `<small>${deps.escapeHtml(r.hint)}</small>` : '') + `</button>`;
    }
  };
  add('Actions', matchSort(q, actionRows()).slice(0, 8));
  const there = matchSort(q, pageRows()).slice(0, 8);
  const back = waysBack(), asked = back.filter(r => !q || asksFor(r, q));
  add('Pages', [...there, ...asked]);
  add('On this page', matchSort(q, fieldRows()).slice(0, 8).map(r => found(q, r)));
  if (q) add('Elsewhere on this page', elsewhereRows(q));
  if (q.length >= 3 && deps.state.gh) {
    items.push({ keep: true, run: () => runSearch(q) });
    html += `<div class="kiln-pal-sec">Site text</div>`
      + `<button type="button" class="kiln-pal-item" role="option" data-i="${items.length - 1}">`
      + `<span class="kiln-pal-name">Search site text for “${deps.escapeHtml(q)}” ↵</span></button>`;
  }
  if (!asked.length && !there.length && pages && q.length >= 3) add('Not on the site now', back.filter(r => r.name === GONE.name));
  if (!items.length) html = `<div class="kiln-pal-note">${!pages && deps.state.gh ? 'Loading pages…' : 'Nothing matches.'}</div>`;
  listEl.innerHTML = html;
  sel = 0;
  paintSel();
}

// ─── Site-wide text search ───────────────────────────────────────────────────

function sitePages() {
  if (!deps.state.gh) { pages = pages || []; return Promise.resolve(pages); }   // sandbox: no repo
  if (!pagesPromise && generated()) {
    // Each page was read from the built site to be listed at all: its words
    // and title are kept, so searching the site's text asks for nothing more.
    pagesPromise = deps.builtPages().then((list) => {
      for (const p of list) fileCache.set(p.url, { flat: p.flat, title: p.title });
      pages = list.map(p => p.url);
      if (isOpen() && viewMode === 'list') render();
      return pages;
    }).catch(() => { pagesPromise = null; pages = pages || []; return pages; });
  }
  if (!pagesPromise) {
    pagesPromise = deps.listSitePages().then((all) => {
      // Editors: only in-scope pages — never fetch (or list) what the UI scope hides.
      pages = deps.mode === 'editor' ? all.filter(p => deps.pageInScope(p)) : all;
      if (isOpen() && viewMode === 'list') render();
      return pages;
    }).catch((err) => { deps.stopped(err); pagesPromise = null; pages = pages || []; return pages; });
  }
  return pagesPromise;
}

/** Raw page HTML → { flat: visible text, title } for matching and snippets. */
function flatten(raw) {
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  doc.querySelectorAll('script,style,noscript,[data-kiln-notice]').forEach(n => n.remove());
  return { flat: (doc.body?.textContent || '').replace(/\s+/g, ' ').trim(), title: (doc.title || '').trim() };
}

/** Up to 3 case-insensitive matches with ~80 chars of context each. */
function findSnippets(flat, q) {
  const out = [];
  for (const m of flat.matchAll(asTyped(q))) {
    const i = m.index, end = i + m[0].length, a = Math.max(0, i - 38), b = Math.min(flat.length, end + 38);
    out.push({ pre: (a > 0 ? '…' : '') + flat.slice(a, i), hit: m[0], post: flat.slice(end, b) + (b < flat.length ? '…' : '') });
    if (out.length === 3) break;
  }
  return out;
}

/** Pages read for a search: each is a request to GitHub, which allows an owner 5,000 an hour. */
const SEARCHED = 300;

async function runSearch(q) {
  const token = ++searchToken;
  viewMode = 'search';
  items = [];
  sel = 0;
  listEl.innerHTML = `<div class="kiln-pal-note" id="kiln-pal-prog">Searching…</div>`;
  const st = deps.state;
  if (st.page?.path && st.page.text && !fileCache.has(st.page.path)) fileCache.set(st.page.path, flatten(st.page.text));
  const every = await sitePages(), paths = every.slice(0, SEARCHED);
  const beyond = every.length > paths.length ? every.length : 0;   // a large site: what was not looked at is said
  if (token !== searchToken || !isOpen()) return;
  const hits = [];
  let next = 0, done = 0;
  const work = async () => {
    while (next < paths.length && token === searchToken && isOpen()) {
      const p = paths[next++];
      try {
        if (!fileCache.has(p)) fileCache.set(p, flatten((await deps.fetchFile(p)).text));
        if (token !== searchToken) return;
        const f = fileCache.get(p);
        const snips = findSnippets(f.flat, q);
        if (snips.length) { hits.push({ path: p, title: f.title, snips }); renderHits(q, hits, done, paths.length, beyond); }
      } catch { /* unreadable file — skip it */ }
      done++;
      const n = listEl.querySelector('#kiln-pal-prog');
      if (n) n.textContent = `Searching… ${done}/${paths.length}`;
    }
  };
  await Promise.all([work(), work(), work(), work(), work(), work()]);
  if (token === searchToken && isOpen()) renderHits(q, hits, paths.length, paths.length, beyond);
}

function renderHits(q, hits, done, total, beyond = 0) {
  if (viewMode !== 'search' || !isOpen()) return;
  items = [];
  let html = done < total
    ? `<div class="kiln-pal-note" id="kiln-pal-prog">Searching… ${done}/${total}</div>`
    : (hits.length ? '' : `<div class="kiln-pal-note">No matches for “${deps.escapeHtml(q)}”${beyond ? ` in the first ${total} of ${beyond} pages` : ''}.</div>`)
      + (hits.length && beyond ? `<div class="kiln-pal-note">From the first ${total} of ${beyond} pages.</div>` : '');
  for (const h of hits) {
    html += `<div class="kiln-pal-sec">${deps.escapeHtml(pageUrl(h.path))}${h.title ? ` (${deps.escapeHtml(h.title)})` : ''}</div>`;
    for (const s of h.snips) {
      items.push({ run: () => gotoMatch(h.path, q) });
      html += `<button type="button" class="kiln-pal-item kiln-pal-snip" role="option" data-i="${items.length - 1}">`
        + `<span class="kiln-pal-name">${deps.escapeHtml(s.pre)}<span class="kiln-pal-hit">${deps.escapeHtml(s.hit)}</span>${deps.escapeHtml(s.post)}</span></button>`;
    }
  }
  listEl.innerHTML = html;
  sel = Math.max(0, Math.min(sel, items.length - 1));
  paintSel();
}

function gotoMatch(path, q) {
  if (!isHere(path)) { location.href = encodeURI(pageUrl(path)); return; }
  const ql = q.toLowerCase();
  const el = [...document.querySelectorAll('[data-cms],[data-cms-repeat],[data-kiln-source]')]
    .filter(n => (n.textContent || '').replace(/\s+/g, ' ').toLowerCase().includes(ql))
    .sort((a, b) => a.textContent.length - b.textContent.length)[0];   // most specific container
  if (el) flashTo(el);
  else deps.setStatus('That text is on this page but outside its editable sections', 'idle');
}

function flashTo(el) {
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('kiln-flash');
  void el.offsetWidth;   // restart the animation
  el.classList.add('kiln-flash');
  setTimeout(() => el.classList.remove('kiln-flash'), 1500);
}

/** Repo path → served URL (inverse of pageFileCandidates, honoring cfg.root). */
function pageUrl(p) {
  if (generated()) return String(p);   // already an address on the built site
  let u = String(p);
  const root = (deps.cfg.root || '').replace(/^\/+|\/+$/g, '');
  if (root && u.startsWith(root + '/')) u = u.slice(root.length + 1);
  if (u === 'index.html') u = '';
  else if (u.endsWith('/index.html')) u = u.slice(0, -10);   // keep the trailing slash
  return '/' + u;
}
