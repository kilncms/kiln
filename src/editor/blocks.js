/**
 * "+ Add section": the divider between two sections of a page, and what it opens.
 *
 * Hovering the gap between sections shows a slim "+ Add section" divider;
 * clicking it opens a picker. It offers, in this order:
 *   - the site's block library, when it has one: every `_blocks/*.html` file
 *     is a ready-made section (a single top-level element with data-cms fields
 *     inside) that whoever built the site approved;
 *   - the sections of this page, and then of the site's other pages
 *     (own-sections.js), each as a small true picture of it. What is added is a
 *     copy, marked for editing.
 * On a page where there is nothing to offer, there is no divider.
 *
 * Where the dividers stand is read from the page's own file, so that a site
 * whose sections lie deep in a builder's wrappers has them between its
 * sections too; an element of the file is found on the screen by its place,
 * its id and its classes (liveOf). Where that cannot be done they stand
 * between the direct children of <main>, as they always did.
 *
 * Inserts are sanitized, key-deduped against the page, and staged as
 * pendingStructural ops, published through the exact pipeline the existing
 * "＋ Add a gallery or events" flow uses. Hovering a removable section (one
 * removeKilnSection can locate by a key in it, or one whose insert is still
 * pending) shows a "✕ Remove section" affordance.
 *
 * Editor chrome only: main.js hands its seams in via initBlocks(deps) (no
 * circular import, same pattern as suggest.js/comments.js). The pure helpers
 * up top are exported for node unit tests and must stay DOM-free.
 */

import { offersSections } from './grants.js';
import { pagesBeside, isOwnPage } from './new-from-site.js';
import { notDone } from './plain-failure.js';
import { demoSays } from './tryout.js';
import { collectCmsKeys, uniquifyCmsKeys } from './cms-keys.js';
import { EACH_PAGE, copyOf, offered, pageNames, readSections, sectionAt, wearable } from './own-sections.js';

// ─── Pure helpers (node-testable — no DOM access here) ───────────────────────

export { collectCmsKeys, uniquifyCmsKeys };

/**
 * A block file's optional manifest: FIRST line `<!-- kiln-block: {"title":…,
 * "description":…} -->`. Returns { title, description, html } — title and
 * description null when absent/unparsable, html with the comment stripped.
 */
export function parseBlockManifest(text) {
  const src = String(text ?? '');
  const m = src.match(/^\uFEFF?[ \t]*<!--\s*kiln-block\s*:\s*(\{[\s\S]*?\})\s*-->[ \t]*\r?\n?/);
  let meta = null;
  if (m) { try { meta = JSON.parse(m[1]); } catch { meta = null; } }
  return {
    title: meta && typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : null,
    description: meta && typeof meta.description === 'string' ? meta.description.trim() : null,
    html: m ? src.slice(m[0].length) : src,
  };
}

/** "_blocks/feature-cards.html" → "Feature cards" (fallback when no manifest). */
export function blockTitleFromPath(path) {
  const base = String(path ?? '').split('/').pop().replace(/\.html?$/i, '');
  const words = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : base;
}

// ─── Chrome (browser-only from here down) ────────────────────────────────────

let deps = null;
let layer = null;         // #kiln-blocks-layer — absolute overlay, joins KILN_CHROME
let host = null;          // <main> (fallback <body>) — same target as appendMain
let gaps = [];            // divider elements, one per boundary (last = end slot)
let places = [];          // what each divider stands behind, as of the last refresh: { nodes, last, at, section }
let lastSecs = [];        // the sections' last elements, in the same order (for hover hit-tests)
let removeBtn = null;     // the floating "✕ Remove section" affordance
let removeTarget = null;  // { sec, info } while removeBtn is showing
let ro = null, mo = null, observed = [], rafPending = false;
let nearSec = null;       // the section last touched: on a phone only its dividers show
let nearPart = null;      // the words last touched: a divider that would lie over them stays away
let yieldPending = false;
let _blocksPromise = null;                  // session cache: the parsed block list
const insertedNodes = new WeakMap();        // section node → its pending insert op

export function initBlocks(d) {
  if (deps) return;
  deps = d;
  const { mode, state, cfg, hasFeature, pageInScope } = deps;
  if (!offersSections({ mode, sandbox: !!cfg.sandbox, granted: hasFeature('blocks'), scope: state.scope, pageInScope: mode !== 'editor' || !!cfg.sandbox || pageInScope(), pageFile: state.page?.path })) return;
  // Deferred: in the sandbox init runs synchronously at module load, before
  // main.js's own module consts (KILN_CHROME etc.) are initialized.
  requestAnimationFrame(buildChrome);
}

function buildChrome() {
  if (layer) return;
  host = document.querySelector('main') || document.body;
  layer = document.createElement('div');
  layer.id = 'kiln-blocks-layer';
  document.body.appendChild(layer);

  removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'kiln-block-remove';
  removeBtn.textContent = '✕ Remove section';
  removeBtn.hidden = true;
  removeBtn.onclick = onRemoveClick;
  layer.appendChild(removeBtn);

  // Reposition when sections change (insert/remove/undo) or resize. The
  // ResizeObserver also catches late reflows (images loading into a section).
  mo = new MutationObserver(scheduleRefresh);
  mo.observe(host, { childList: true });
  ro = new ResizeObserver(scheduleRefresh);
  window.addEventListener('resize', scheduleRefresh);
  document.addEventListener('mouseover', onHover, true);
  // On a phone a divider between every pair of sections crowds short ones:
  // only the section last touched keeps its two. Everywhere, a divider gives
  // way to Kiln's own fixed controls when it scrolls under them.
  document.addEventListener('pointerdown', onTouchSection, true);
  window.addEventListener('scroll', scheduleYield, { passive: true });
  window.addEventListener('kiln:chrome', scheduleYield);
  refresh();
}

/** Which dividers border `sec`: the one before it and the one after it. Pure. */
export function nearGaps(count, index) {
  if (index < 0 || index >= count) return [];
  return index === 0 ? [0] : [index - 1, index];
}

/**
 * Whether a divider's box (top, bottom) runs into any of the boxes held by
 * Kiln's fixed controls. A divider is as wide as the page, so only the
 * vertical overlap counts. `pad` keeps a little air between them. Pure.
 */
export function yieldsTo(gap, held, pad = 6) {
  return held.some(h => h && h.bottom > h.top && gap.top < h.bottom + pad && gap.bottom > h.top - pad);
}

/**
 * Of the dividers `near` the touch, those that do not lie over the words that
 * were touched. One that came up over a part of one line took the rest of the
 * tap: "Add a section" opened where the person meant to write. Pure.
 */
export function clearOf(near, boxes, part) {
  return near.filter(i => !boxes[i] || !yieldsTo(boxes[i], [part], 0));
}

function onTouchSection(e) {
  const t = e.target;
  if (!(t instanceof Element) || t.closest('#kiln-blocks-layer')) return;
  if (deps.isKilnChrome(t)) return;
  const sec = placeWith(t)?.last || null;
  const part = t.closest('[data-cms]');
  if (sec === nearSec && part === nearPart) return;
  nearSec = sec;
  nearPart = part;
  markNear();
}

function markNear() {
  const near = lastSecs.length ? nearGaps(lastSecs.length, lastSecs.indexOf(nearSec)) : [0];
  const want = new Set(nearPart?.isConnected ? clearOf(near, gaps.map(g => g.getBoundingClientRect()), nearPart.getBoundingClientRect()) : near);
  gaps.forEach((gap, i) => gap.classList.toggle('kiln-gap-near', want.has(i)));
}

function scheduleYield() {
  if (yieldPending) return;
  yieldPending = true;
  requestAnimationFrame(() => { yieldPending = false; markYield(); });
}

/** Hide any divider that would sit under the pencil, its Undo/Redo/Publish row or the demo banner. */
function markYield() {
  if (!gaps.length) return;
  const held = (deps.heldBoxes ? deps.heldBoxes() : []);
  for (const gap of gaps) {
    const r = gap.getBoundingClientRect();
    gap.classList.toggle('kiln-gap-yield', held.length > 0 && yieldsTo({ top: r.top, bottom: r.bottom }, held));
  }
}

function scheduleRefresh() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(refresh);
}

/** The place whose section holds `t`, or undefined. */
const placeWith = (t) => places.find(p => p.nodes.some(n => n === t || n.contains(t)));

/** What this page's file reads now, with the sections that wait for Publish in it, and the sections in that text. Read again only when either changed. */
let read = { of: [], text: null, sections: [] };
function ownPage() {
  const { state } = deps;
  const of = [state.page?.text, ...state.pendingStructural];
  if (of.length !== read.of.length || of.some((x, i) => x !== read.of[i])) {
    const text = deps.pageText();
    read = { of, text, sections: text ? readSections(text) : [] };
  }
  return read;
}

/** The element on the screen that `at` ({ tag, nth, id, classes }) is in the file, or null. The page's scripts may have moved things and added classes of their own. */
function liveOf(at) {
  const all = [...document.getElementsByTagName(at.tag)].filter(e => !deps.isKilnChrome(e));
  const is = (e) => {
    if (!e || (at.id && e.id !== at.id)) return false;
    const kept = at.classes.filter(c => e.classList.contains(c)).length;
    return at.classes.length ? kept * 2 >= at.classes.length : true;
  };
  if (is(all[at.nth])) return all[at.nth];
  if (!at.id && !at.classes.length) return null;
  const alike = all.filter(e => is(e) && at.classes.every(c => e.classList.contains(c)));
  return alike.length === 1 ? alike[0] : null;
}

/** Do the children of `el` stand side by side? Something put behind one of them would be one more column. */
function sideBySide(el) {
  const cs = getComputedStyle(el);
  const row = /flex$/.test(cs.display) && cs.flexDirection.startsWith('row');
  if (!row && !/grid$/.test(cs.display)) return false;
  const boxes = [...el.children].filter(c => !deps.isKilnChrome(c) && !/^(?:absolute|fixed)$/.test(getComputedStyle(c).position)).map(c => c.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1);
  if (boxes.length === 1) return row && cs.flexWrap === 'nowrap' && boxes[0].width < el.clientWidth * 0.98;
  return boxes.some((r, i) => i > 0 && r.top < boxes[i - 1].bottom - 4 && (r.left >= boxes[i - 1].right - 4 || r.right <= boxes[i - 1].left + 4));
}

/** The places a section can be put behind: one after each section of the page's file that is on the screen. */
function placesFromFile() {
  const { text, sections } = ownPage();
  const out = [];
  for (const s of sections) {
    let last = liveOf(s.last), section = s, at = { ...s.last, like: s.like };
    if (!last) continue;
    const nodes = [last], first = s.first.tag === s.last.tag && s.first.nth === s.last.nth ? last : liveOf(s.first);
    for (let n = last; n !== first && first?.parentElement === last.parentElement && n.previousElementSibling;) { n = n.previousElementSibling; nodes.unshift(n); if (n === first) break; }
    // One column of several: what stands side by side is one section.
    let box = last, up = 0;
    while (up < s.above.length && box.parentElement && sideBySide(box.parentElement)) { box = box.parentElement; up++; }
    if (up) {
      at = s.above[up - 1];
      if (liveOf(at) !== box || out.some(p => p.last === box)) continue;
      last = box;
      nodes.splice(0, nodes.length, box);
      section = sectionAt(text, at) || { ...s, copy: false };
    }
    if (nodes.every(n => n.getBoundingClientRect().height <= 20)) continue;
    out.push({ nodes, last, at: { tag: at.tag, nth: at.nth, like: at.like }, section });
  }
  return out;
}

/** The page's top-level sections as the screen has them: direct children of <main>, skipping chrome. */
function placesOnScreen() {
  const secs = [...host.children].filter(c => !deps.isKilnChrome(c) && c.getBoundingClientRect().height > 20);
  // After the last of them is the end of the page (appendMain).
  return secs.map((last, i) => ({ nodes: [last], last, end: i === secs.length - 1 }));
}

/** Is there anything to pick on this page? A page with sections of its own always has. For another the library and the other pages are asked, once. */
let elsewhere = null;   // null: not asked yet
function hasOffers() {
  if (deps.cfg.sandbox || places.some(p => p.section?.copy) || ownPage().sections.some(s => s.copy)) return true;
  if (elsewhere === null) {
    elsewhere = false;
    Promise.all([loadBlocks(), loadOtherPages()]).then(([blocks, pages]) => { elsewhere = blocks.length > 0 || pages.length > 0; if (elsewhere) scheduleRefresh(); })
      .catch(err => console.warn('[kiln] looking for sections to add', err));
  }
  return elsewhere;
}

function refresh() {
  rafPending = false;
  if (!layer) return;
  places = deps.cfg.sandbox ? [] : placesFromFile();
  if (!places.length) places = placesOnScreen();
  const secs = lastSecs = places.map(p => p.last);
  // Watch what holds the sections, and the sections, for changes, but only RE-observe when the set
  // actually changed: observe() fires an initial notification, so blindly
  // re-observing here would schedule refresh forever.
  const wanted = [...new Set([host, ...secs.map(s => s.parentElement), ...secs])];
  if (wanted.length !== observed.length || wanted.some((el, i) => el !== observed[i])) {
    ro.disconnect();
    mo.disconnect();
    observed = wanted;
    observed.forEach(el => ro.observe(el));
    new Set([host, ...secs.map(s => s.parentElement)]).forEach(el => mo.observe(el, { childList: true }));
  }

  // One divider after each section. An empty page still gets one, when there is something to add to it.
  const want = hasOffers() ? Math.max(secs.length, 1) : 0;
  while (gaps.length > want) gaps.pop().remove();
  while (gaps.length < want) {
    const gap = document.createElement('div');
    gap.className = 'kiln-block-gap';
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '＋ Add section';
    b.onclick = (e) => { e.stopPropagation(); openPicker(gap._place || null); };
    gap.appendChild(b);
    layer.appendChild(gap);
    gaps.push(gap);
  }
  const rects = secs.map(s => s.getBoundingClientRect());
  gaps.forEach((gap, i) => {
    const hostRect = (secs[i]?.parentElement || host).getBoundingClientRect();
    // Between two sections the divider sits on the seam; after the last, or where something else follows, right under it.
    const next = places[i + 1]?.nodes[0].getBoundingClientRect();
    const seam = next && next.top >= rects[i].bottom - 40 && next.top - rects[i].bottom < 160;
    const y = !secs.length ? hostRect.top + scrollY + 12
      : seam ? (rects[i].bottom + next.top) / 2 + scrollY
      : rects[i].bottom + scrollY + 6;
    gap._place = places[i] && !places[i].end ? places[i] : null;   // null = end of page (appendMain)
    gap.style.top = y + 'px';
    gap.style.left = hostRect.left + scrollX + 'px';
    gap.style.width = Math.max(hostRect.width, 120) + 'px';
  });
  if (nearSec && !secs.includes(nearSec)) nearSec = null;
  markNear();
  markYield();
}

// ─── "✕ Remove section" ──────────────────────────────────────────────────────

/** The key removeKilnSection would locate this section by: of a list in it, or of any part of one that was added. */
function removableSectionKey(sec) {
  if (/\bkiln-added\b/.test(sec.getAttribute('class') || '')) {
    const k = sec.querySelector('[data-cms-repeat]')?.getAttribute('data-cms-repeat')
      || sec.getAttribute('data-cms-repeat') || sec.getAttribute('data-cms') || sec.querySelector('[data-cms]')?.getAttribute('data-cms');
    if (k) return k;
  }
  return sec.getAttribute('data-cms-repeat') || null;
}

/** A pending insert op (this session, not yet published) that created `sec`. */
function pendingInsertOp(sec) {
  const { state } = deps;
  const direct = insertedNodes.get(sec);
  if (direct && state.pendingStructural.includes(direct)) return direct;
  // The gallery/events flow doesn't register nodes here — match by repeat key.
  const key = removableSectionKey(sec);
  if (!key) return null;
  return state.pendingStructural.find(o =>
    (o.op === 'insertAfter' || o.op === 'appendMain') && o.key === key) || null;
}

/**
 * How this section can be removed, or null. Never offers a remove that publish
 * can't perform: a published section must carry (or wrap, via .kiln-added) a
 * key that resolves in the page SOURCE.
 */
function removableInfo(sec) {
  const { state, cfg, mode, keyInScope } = deps;
  const pendingOp = pendingInsertOp(sec);
  if (pendingOp) return { pendingOp };               // remove = withdraw the insert
  const key = removableSectionKey(sec);
  if (!key) return null;
  if (mode === 'editor' && !keyInScope(key)) return null;
  if (!cfg.sandbox && !state.fields?.fields?.has(key)) return null;
  return { key };
}

function onHover(e) {
  if (!removeBtn || document.getElementById('kiln-modal')) return;
  const t = e.target;
  if (!(t instanceof Element)) return;
  if (t === removeBtn || removeBtn.contains(t)) return;     // keep it clickable
  const added = t.closest('.kiln-added');
  const place = !deps.isKilnChrome(t) ? placeWith(t) : null;
  const sec = place ? (added && place.nodes.some(n => n.contains(added)) ? added : place.last) : null;
  const info = sec ? removableInfo(sec) : null;
  if (!info) {
    if (!t.closest('#kiln-blocks-layer')) hideRemove();
    return;
  }
  const r = sec.getBoundingClientRect();
  removeTarget = { sec, info };
  removeBtn.hidden = false;
  removeBtn.style.top = (r.top + scrollY + 8) + 'px';
  removeBtn.style.left = (r.right + scrollX - 8) + 'px';   // translateX(-100%) in CSS
}

function hideRemove() {
  removeTarget = null;
  if (removeBtn) removeBtn.hidden = true;
}

function onRemoveClick() {
  if (!removeTarget) return;
  const { state, cfg, pushUndoEntry, refreshPublishButton, setStatus } = deps;
  const { sec, info } = removeTarget;
  hideRemove();
  const parent = sec.parentElement, next = sec.nextSibling;
  const place = () => parent.insertBefore(sec, next);
  if (info.pendingOp) {
    // Not published yet — withdraw the staged insert (op and node travel
    // together; `unstaged` tells applyUndoStep both were present "before").
    const i = state.pendingStructural.indexOf(info.pendingOp);
    if (i !== -1) state.pendingStructural.splice(i, 1);
    sec.remove();
    pushUndoEntry({ steps: [{ structural: { node: sec, op: cfg.sandbox ? null : info.pendingOp, html: info.pendingOp.html, unstaged: true, place } }] });
    setStatus('Section removed (it was never published). ⌘Z restores it.', 'saved');
  } else {
    const op = cfg.sandbox ? null : { op: 'removeSection', key: info.key };
    if (op) state.pendingStructural.push(op);
    sec.remove();
    pushUndoEntry({ steps: [{ structural: { node: sec, op, html: null, removed: true, place } }] });
    setStatus(cfg.sandbox ? 'Section removed (demo). ⌘Z undoes it.'
      : 'Section removed. Publish to make it real (⌘Z undoes).', 'saved');
  }
  refreshPublishButton();
  scheduleRefresh();
}

// ─── The block picker ────────────────────────────────────────────────────────

/** One look at the site's files, for the library and the other pages. A failed one is not kept. */
let _tree = null;
function siteFiles() {
  const { cfg, ghRequest } = deps;
  if (!_tree) _tree = ghRequest('GET', `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch || 'main')}?recursive=1`).then(t => (t.tree || []).filter(e => e.type === 'blob'));
  _tree.catch(() => { _tree = null; });
  return _tree;
}

/** Fetch + parse `_blocks/*.html` from the repo (cached per session). */
async function loadBlocks() {
  if (!_blocksPromise) {
    _blocksPromise = (async () => {
      const { fetchFile, sanitizeBlock } = deps;
      const paths = (await siteFiles()).filter(t => /^_blocks\/[^/]+\.html$/.test(t.path)).map(t => t.path).sort();
      const blocks = await Promise.all(paths.map(async (path) => {
        const { text } = await fetchFile(path);
        const { title, description, html } = parseBlockManifest(text);
        return {
          path,
          slug: path.split('/').pop().replace(/\.html?$/i, ''),
          title: title || blockTitleFromPath(path),
          description: description || '',
          clean: sanitizeBlock(html),   // scripts/handlers gone before preview OR insert
        };
      }));
      return blocks.filter(b => b.clean && b.clean.trim());
    })();
  }
  try { return await _blocksPromise; }
  catch (err) { _blocksPromise = null; throw err; }   // a failed fetch isn't cached
}

/** The folder of the repository the site is served from, and this page's file in it. */
const siteRoot = () => (deps.cfg.root ? deps.cfg.root.replace(/^\/+|\/+$/g, '') + '/' : '');
const relOf = (path) => { const root = siteRoot(); return path.startsWith(root) ? path.slice(root.length) : path; };

/** The sections of the site's other pages that would look here as they look there: [{ name, rel, text, sections }], read once. */
let _others = null;
function loadOtherPages() {
  if (!_others) {
    _others = (async () => {
      const { state, fetchFile, menuHrefs } = deps;
      const root = siteRoot(), here = relOf(state.page.path);
      const pages = (await siteFiles()).filter(e => e.path.startsWith(root)).map(e => ({ rel: e.path.slice(root.length), size: e.size })).filter(e => isOwnPage(e.rel, e.size ?? 1)).map(e => e.rel);
      const read = await Promise.all(pagesBeside({ pages, here, menuHrefs: menuHrefs() }).map(async rel => {
        try { return { rel, text: (await fetchFile(root + rel)).text }; } catch (err) { console.warn('[kiln] a page could not be read for its sections', rel, err); return null; }
      }));
      const got = read.filter(Boolean), names = pageNames(got, state.page.text);
      return got.map((p, i) => ({ ...p, name: names[i], sections: wearable(readSections(p.text, [state.page.text, ...got.filter(o => o !== p).map(o => o.text)]), p.text, state.page.text).filter(s => s.copy) })).filter(p => p.sections.length);
    })();
    _others.catch(() => { _others = null; });
  }
  return _others;
}

/** The page's own look, for style-accurate previews: head stylesheets + inline styles. */
function pageStyleHead() {
  const { escapeHtml } = deps;
  let out = '';
  document.querySelectorAll('link[rel~="stylesheet"],style:not([data-kiln])').forEach(el => {
    if (el.tagName === 'STYLE' && el.namespaceURI !== document.documentElement.namespaceURI) return;
    if (el.tagName === 'LINK') {
      out += `<link rel="stylesheet" href="${escapeHtml(el.href)}"${el.media ? ` media="${escapeHtml(el.media)}"` : ''}>`;
    } else {
      out += `<style>${el.textContent}</style>`;
    }
  });
  return out;
}

async function openPicker(place) {
  const { cfg, modal, escapeHtml } = deps;
  if (cfg.sandbox) {
    // the dialog a real site opens, saying what it would hold
    modal(`<h3>Add a section</h3>
      <p class="kiln-dim">${escapeHtml(demoSays('blocks'))}</p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Close</button></div>`);
    return;
  }
  const m = modal(`
    <h3>Add a section</h3>
    <p class="kiln-dim">Choose one to start from. A copy goes where you clicked, and its words and pictures are yours to change.</p>
    <div id="kiln-blk-list" class="kiln-inv-list"></div>
    <p class="kiln-dim" id="kiln-blk-wait" role="status">Looking at your site…</p>
    <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Cancel</button></div>`);
  m.querySelector('.kiln-modal-card').classList.add('kiln-blk-card');
  const list = m.querySelector('#kiln-blk-list'), wait = m.querySelector('#kiln-blk-wait');
  const here = ownPage(), seen = new Set(), failed = [];
  // The library first, when there is one: it is what the site's owner approved.
  let blocks = [];
  try { blocks = await loadBlocks(); } catch (err) { console.error('[kiln] blocks', err); failed.push(err); }
  if (!m.isConnected) return;    // closed while loading
  if (blocks.length) { groupTitle(list, 'Ready-made sections'); renderBlockList(m, list, blocks, place); }
  // Then this page's, as they stand on it, and the other pages'.
  const own = offered([...new Set([...places.map(p => p.section), ...(places.some(p => p.section) ? [] : here.sections)].filter(Boolean))], seen);
  if (own.length) renderOwn(m, list, 'On this page', own, { text: here.text, rel: relOf(deps.state.page.path) }, place);
  wait.textContent = 'Looking at your other pages…';
  let pages = [];
  try { pages = await loadOtherPages(); } catch (err) { console.error('[kiln] sections of other pages', err); failed.push(err); }
  if (!m.isConnected) return;
  for (const p of pages) {
    const some = offered(p.sections, seen, EACH_PAGE);
    if (some.length) renderOwn(m, list, `On ${p.name}`, some, p, place);
  }
  wait.textContent = failed.length ? deps.stopped(failed[0]) || notDone('Some of your site’s sections could not be read.', failed[0])
    : list.children.length ? '' : 'There is no section here to start from yet.';
  wait.hidden = !wait.textContent;
}

function groupTitle(list, words) {
  const h = document.createElement('h4');
  h.className = 'kiln-own-from';
  h.textContent = words;
  list.appendChild(h);
}

/** Calls `draw` for an element when it comes into view (a picture is a page of its own: none is drawn before it is seen). */
function whenSeen(el, draw) {
  if (typeof IntersectionObserver === 'undefined') { draw(); return; }
  const io = new IntersectionObserver((entries) => { if (entries.some(e => e.isIntersecting)) { io.disconnect(); draw(); } }, { rootMargin: '150px' });
  io.observe(el);
}

/** The keys in use on this page: those of its file, and of what waits for Publish. */
function keysTaken() {
  const { state } = deps;
  const taken = new Set(state.fields?.fields ? [...state.fields.fields.keys()] : []);
  for (const op of state.pendingStructural) {
    if (op.key) taken.add(op.key);
    if (op.html) for (const k of collectCmsKeys(op.html)) taken.add(k);
  }
  return taken;
}

/** Sections the site has, side by side as small pictures of themselves. `page`: { text, rel } of the page they are on. */
function renderOwn(m, list, title, sections, page, place) {
  const { state, escapeHtml, sanitizeOwn } = deps;
  const grid = document.createElement('div');
  grid.className = 'kiln-own';
  const here = ownPage().text;
  for (const s of sections) {
    let made = null;
    try { made = copyOf(s, { there: page.text, here, from: page.rel, to: relOf(state.page.path), taken: keysTaken() }); } catch (err) { console.warn('[kiln] a section could not be copied', err); }
    const clean = made && sanitizeOwn(made.html);
    if (!clean || !clean.trim()) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kiln-own-sec';
    b.innerHTML = `<span class="kiln-own-pic" aria-hidden="true"></span><strong>${escapeHtml(s.title)}</strong>${s.words ? `<small>${escapeHtml(s.words)}</small>` : ''}`;
    b.onclick = () => { m.remove(); insertBlock({ clean, title: s.title, slug: 'section', own: true }, place); };
    grid.appendChild(b);
    whenSeen(b, () => drawOwn(b.querySelector('.kiln-own-pic'), clean, place));
  }
  if (!grid.children.length) return;
  groupTitle(list, title);
  list.appendChild(grid);
}

const attrsOf = (el, without = /^$/) => [...el.attributes].filter(a => !/^on|^contenteditable$/i.test(a.name) && !without.test(a.name)).map(a => ` ${a.name}="${deps.escapeHtml(a.name === 'class' ? a.value.split(/\s+/).filter(c => !/^kiln-(?!added)/.test(c)).join(' ') : a.value)}"`).join('');

/**
 * Of the parts of a section that cannot be seen, those to show: what waits for a script of the page to bring it in
 * (a fade, a slide). Not the slides of a slider that lie over the one that is up: a visitor sees one at a time. When
 * none is up, the first. `parts`: every element with what it stands in (`of`), what it is ({ tag, classes }), its
 * place in the layout (`laid`) and where it is drawn (`drawn`), in the order of the page. Pure.
 */
export function toShow(parts) {
  const over = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const small = Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
    return w > 0 && h > 0 && w * h > small * 0.6;
  };
  const same = (a, b) => ['left', 'top', 'right', 'bottom'].every(k => Math.abs(a[k] - b[k]) < 2);
  const alike = (a, b) => a.tag === b.tag && (a.classes.length && b.classes.length ? a.classes.some(c => b.classes.includes(c)) : a.classes.length === b.classes.length);
  // Laid out in one place, or moved to the very same one from far off. A line that is to slide in is drawn a little lower, over the next: that is no slide.
  const far = (a, b) => Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top)) > 100;
  const inPlaceOf = (a, b) => a.of === b.of && alike(a.sort, b.sort) && (over(a.laid, b.laid) || (same(a.drawn, b.drawn) && far(a.laid, b.laid)));
  const up = new Set(parts.filter(p => !p.hidden));
  for (const p of parts) if (p.hidden && ![...up].some(o => inPlaceOf(o, p))) up.add(p);
  return parts.filter(p => p.hidden && up.has(p));
}

/** What waits for a script of the page to bring it in is shown at once. */
function showAll(root, win, show) {
  const waits = (el) => Number(win.getComputedStyle(el).opacity) < 0.05 && (el.textContent.trim() || el.matches('img, video, picture') || el.querySelector('img, video, picture'));
  const hidden = new Set([root, ...root.querySelectorAll('*')].filter(waits));
  const parts = [...new Set([...hidden].flatMap(el => (el === root ? [el] : [...el.parentElement.children])))].map(el => {
    const drawn = el.getBoundingClientRect(), left = el.offsetLeft, top = el.offsetTop;
    return { el, hidden: hidden.has(el), of: el.parentElement, sort: { tag: el.tagName, classes: [...el.classList] }, drawn, laid: left === undefined ? drawn : { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight } };
  });
  for (const p of toShow(parts)) show(p.el);
}

/**
 * A true picture of a section: the copy itself, in a page of its own with this
 * page's stylesheets and with what would be around it where it goes, drawn
 * small. The frame runs nothing (no allow-scripts); allow-same-origin is only
 * so that we can measure where in it the section is.
 */
function drawOwn(pic, clean, place) {
  const around = [];
  for (let n = place?.last.parentElement || host; n && n !== document.body && n !== document.documentElement; n = n.parentElement) around.unshift(n);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.tabIndex = -1;
  const W = Math.min(Math.max(document.documentElement.clientWidth, 360), 1280), H = Math.max(window.innerHeight, 600);
  frame.style.width = W + 'px';
  frame.style.height = H + 'px';
  frame.style.visibility = 'hidden';
  frame.onload = () => {
    const doc = frame.contentDocument, el = doc?.querySelector('[data-kiln-picture] .kiln-added');
    if (!el) { frame.remove(); return; }
    showAll(el, frame.contentWindow, (e) => { e.style.setProperty('opacity', '1', 'important'); e.style.setProperty('transform', 'none', 'important'); });
    let r = el.getBoundingClientRect();
    if (r.bottom > H) { frame.style.height = Math.min(Math.ceil(r.bottom), 4000) + 'px'; r = el.getBoundingClientRect(); }
    // Nothing to see: its name and its words say what it is.
    if (r.width < 20 || r.height < 8) { frame.remove(); return; }
    const scale = Math.min(1, pic.clientWidth / r.width);
    pic.style.height = Math.round(Math.min(Math.max(r.height * scale, 40), 170)) + 'px';
    frame.style.transform = `scale(${scale}) translate(${-r.left}px, ${-r.top}px)`;
    frame.style.visibility = '';
  };
  frame.srcdoc = `<!doctype html><html${attrsOf(document.documentElement)}><head><meta charset="utf-8"><base href="${deps.escapeHtml(document.baseURI)}">${pageStyleHead()}`
    + `<style>html,body{overflow:hidden!important;height:auto!important}*{animation:none!important;transition:none!important}</style></head><body${attrsOf(document.body)}>`
    + around.map((n, i) => `<div${attrsOf(n)}${i === around.length - 1 ? ' data-kiln-picture' : ''}>`.replace(/^<div/, `<${n.tagName.toLowerCase()}`)).join('')
    + (around.length ? '' : '<div data-kiln-picture>') + clean.replace(/\sloading=(["'])lazy\1/gi, '')
    + (around.length ? [...around].reverse().map(n => `</${n.tagName.toLowerCase()}>`).join('') : '</div>') + '</body></html>';
  pic.appendChild(frame);
}

function renderBlockList(m, list, blocks, place) {
  const { escapeHtml } = deps;
  const styleHead = pageStyleHead();
  for (const b of blocks) {
    const row = document.createElement('div');
    row.className = 'kiln-blk-row';
    row.innerHTML = `<div class="kiln-blk-prev" aria-hidden="true"></div>
      <div class="kiln-blk-meta"><strong>${escapeHtml(b.title)}</strong>
        ${b.description ? `<small>${escapeHtml(b.description)}</small>` : ''}</div>
      <button type="button" class="kiln-btn-publish kiln-blk-add">Add</button>`;
    row.querySelector('.kiln-blk-add').onclick = () => { m.remove(); insertBlock(b, place); };
    list.appendChild(row);
    const prev = row.querySelector('.kiln-blk-prev');
    prev._block = b;
    whenSeen(prev, () => renderPreview(prev, styleHead));
  }
}

/** A live thumbnail: the sanitized block inside a fully-sandboxed iframe, wearing the page's stylesheets. */
function renderPreview(prevEl, styleHead) {
  const { escapeHtml } = deps;
  const b = prevEl._block;
  if (!b) return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', '');       // no scripts, opaque origin — belt & braces on top of sanitize
  iframe.tabIndex = -1;
  const W = 1100;                           // laid out at desktop width, scaled down to the thumb
  const scale = Math.max(0.06, (prevEl.clientWidth || 230) / W);
  iframe.style.width = W + 'px';
  iframe.style.height = Math.ceil((prevEl.clientHeight || 120) / scale) + 'px';
  iframe.style.transform = `scale(${scale})`;
  // (Clicks can't reach it anyway: the iframe itself is pointer-events:none.)
  iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base href="${escapeHtml(location.href)}">`
    + styleHead
    + `<style>html,body{margin:0!important;padding:0!important;overflow:hidden}</style>`
    + `</head><body>${b.clean}</body></html>`;
  prevEl.textContent = '';
  prevEl.appendChild(iframe);
}

function insertBlock(block, place) {
  const { state, decorateField, setupRepeat, stageSectionInsert, setStatus } = deps;
  const { html } = uniquifyCmsKeys(block.clean, keysTaken());
  const wrap = document.createElement('div');
  wrap.innerHTML = html.trim();
  let node = wrap.firstElementChild;
  if (!node) { setStatus('That block was not added. Nothing is left of it once Kiln takes out the code it does not allow. Pick another block, or ask whoever builds the site to look at its file.', 'error'); return; }
  if (wrap.children.length > 1) {
    // The convention is ONE top-level element; wrap a multi-root block so the
    // insert (and a later remove) treats it as one section.
    node = document.createElement('section');
    while (wrap.firstChild) node.appendChild(wrap.firstChild);
  }
  // Same marker the gallery/events flow writes: removeKilnSection can then
  // remove the whole section by any repeat key inside it.
  node.classList.add('kiln-added');
  const outer = '\n' + node.outerHTML + '\n';   // captured BEFORE editing chrome decorates it
  const key = node.getAttribute('data-cms-repeat')
    || node.querySelector('[data-cms-repeat]')?.getAttribute('data-cms-repeat')
    || node.querySelector('[data-cms]')?.getAttribute('data-cms')
    || block.slug;
  // Behind a section that itself waits for Publish: should that one be taken back, this one goes where it stood.
  const before = place && insertedNodes.get(place.last);
  const at = place?.at && (before?.like && state.pendingStructural.includes(before) ? { ...place.at, like: { ...place.at.like, else: { tag: before.tag, nth: before.nth, like: before.like } } } : place.at);
  const op = stageSectionInsert({ node, html: outer, key, anchor: place?.last || null, at, name: block.own ? `a copy of “${block.title}”` : block.title });
  if (op) insertedNodes.set(node, op);
  showAll(node, window, (el) => el.animate([{ opacity: 1, transform: 'none' }], { duration: 0, fill: 'forwards' }));
  // Wire it for editing right away (repeat containers first, then fields).
  if (node.hasAttribute('data-cms-repeat')) setupRepeat(node, node.getAttribute('data-cms-repeat'));
  node.querySelectorAll('[data-cms-repeat]').forEach(c => setupRepeat(c, c.getAttribute('data-cms-repeat')));
  node.querySelectorAll('[data-cms]').forEach(n => decorateField(n, n.getAttribute('data-cms')));
  setStatus(block.own ? `A copy of the section is on the page. Change its words and pictures, then Publish${window.matchMedia('(hover: none)').matches ? '' : ' (⌘Z undoes)'}.` : `“${block.title}” added. Edit it, then Publish (⌘Z undoes).`, 'saved');
  scheduleRefresh();
}
