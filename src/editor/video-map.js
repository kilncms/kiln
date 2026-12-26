/**
 * Videos, maps and booking pages on the page: "Add a video", "Add a map", and
 * "Change video" on one that is already there. A booking page is the owner's.
 *
 * Which frames these are is one list, shared with the service (../embeds.js).
 * A frame needs no marks: it is found in the page's file by its address, and
 * by which one it is when the same address stands there twice, so a video that
 * was on the site before Kiln can be changed like one that was added here, also
 * one inside a list. What waits for Publish is one step per frame:
 *
 *   { op: 'frame', id, was, nth, to: { src, title } }   shown at another address
 *   { op: 'frame', id, was, nth, to: null }             taken off the page
 *
 * A frame in a section that itself waits for Publish is changed in that
 * section's own text, so that taking the section back takes it all back.
 *
 * The upper half is pure and tested in node; main.js hands its seams in.
 */

import { parse, defaultTreeAdapter as T } from 'parse5';
import { attrValueRange, emitAttrValue } from '../engine.js';
import { FRAME_ATTRS, embedFrom, embedKind, embedLink } from '../embeds.js';

// ─── The page's file ─────────────────────────────────────────────────────────

const PLACES = ['data-src', 'data-lazy-src', 'data-litespeed-src', 'src'];   // a late one first: its src is only a placeholder
const attrOf = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const blank = (n) => T.isCommentNode(n) || (T.isTextNode(n) && !n.value.trim());
const HOLDS = new Set(['div', 'figure', 'p', 'span', 'center']);

/** The videos and maps of a page's file, in order: { node, place, src, kind, nth } with `nth` among those of the same address. */
export function framesIn(html) {
  const out = [], seen = new Map();
  (function look(n) {
    if (n.tagName === 'iframe' && n.sourceCodeLocation) {
      const place = PLACES.find(p => embedKind(attrOf(n, p)));
      if (place) {
        const src = attrOf(n, place), nth = seen.get(src) || 0;
        seen.set(src, nth + 1);
        out.push({ node: n, place, src, kind: embedKind(src), nth });
      }
    }
    for (const c of n.childNodes || []) look(c);
  })(parse(String(html), { sourceCodeLocationInfo: true }));
  return out;
}

/** What goes with a frame that is taken away: it, and every box around it that holds nothing else. */
function boxOf(node, is) {
  let at = node;
  for (let up = is.parent(at); up && is.alone(up, at); up = is.parent(at)) at = up;
  return at;
}
const inFile = { parent: (n) => T.getParentNode(n), alone: (up, n) => HOLDS.has(up.tagName) && !up.attrs.some(a => a.name.startsWith('data-cms') || a.name === 'id') && !!up.sourceCodeLocation?.endTag && up.childNodes.every(c => c === n || blank(c)) };
const onPage = { parent: (n) => n.parentElement, alone: (up, n) => HOLDS.has(up.localName) && !up.id && ![...up.attributes].some(a => a.name.startsWith('data-cms')) && [...up.childNodes].every(c => c === n || c.nodeType === 8 || (c.nodeType === 3 && !c.data.trim())) };

const SHAPES = [/aspect-ratio:\s*(?:16\s*\/\s*9|9\s*\/\s*16)/, /max-width:\s*(?:100%|360px)/];
const shaped = (style, tall) => (SHAPES.every(s => s.test(style)) ? style.replace(SHAPES[0], `aspect-ratio:${tall ? '9/16' : '16/9'}`).replace(SHAPES[1], `max-width:${tall ? '360px' : '100%'}`) : style);

/** The page's file with one frame changed or taken away; null when it is not there. */
export function changeFrame(html, { was, nth = 0, to }) {
  const f = framesIn(html).find(x => x.src === was && x.nth === nth);
  if (!f) return null;
  if (!to) {
    const at = boxOf(f.node, inFile).sourceCodeLocation;
    return html.slice(0, at.startOffset) + html.slice(at.endOffset);
  }
  if (!embedKind(to.src)) return null;
  const loc = f.node.sourceCodeLocation, start = loc.startTag || loc, cuts = [];
  const set = (name, value) => {
    const at = start.attrs?.[name], range = at && attrValueRange(html, at);
    if (range) cuts.push({ ...range, text: emitAttrValue(value, range.quote) });
    else if (at) cuts.push({ start: at.startOffset, end: at.endOffset, text: `${name}="${emitAttrValue(value, '"')}"` });
    else { const end = start.endOffset - (html.slice(start.startOffset, start.endOffset).endsWith('/>') ? 2 : 1); cuts.push({ start: end, end, text: ` ${name}="${emitAttrValue(value, '"')}"` }); }
  };
  set(f.place, to.src);
  if (to.title !== undefined && to.title !== (attrOf(f.node, 'title') || '')) set('title', to.title);
  const style = attrOf(f.node, 'style') || '', now = shaped(style, !!to.tall);
  if (now !== style) set('style', now);
  return cuts.sort((a, b) => b.start - a.start).reduce((t, c) => t.slice(0, c.start) + c.text + t.slice(c.end), html);
}

/** A new section with a video, a map or a booking page in it. `look`: the site's own type for a heading, as CSS. */
export function frameSection({ kind, src, tall = false, title = '', heading = '', key, look = '', plain = true }) {
  const esc = (s) => emitAttrValue(s, '"'), text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const style = kind !== 'video' ? `display:block;width:100%;height:${kind === 'map' ? 420 : 720}px;border:0` : `display:block;width:100%;max-width:${tall ? '360px' : '100%'};aspect-ratio:${tall ? '9/16' : '16/9'};height:auto;margin:0 auto;border:0`;
  return `\n<section class="kiln-added${plain ? ' kiln-plain' : ''}" style="padding:2.5rem 0${look ? ';' + look : ''}"><div style="max-width:${kind === 'video' ? 860 : 1080}px;margin:0 auto;padding:0 1.25rem">`
    + (heading ? `<h2 class="kiln-added-title" data-cms="${key}_title">${text(heading)}</h2>` : '')
    + `<iframe data-cms="${key}" data-cms-attr="src" src="${esc(src)}" title="${esc(title)}" style="${style}" ${FRAME_ATTRS}></iframe></div></section>\n`;
}

// ─── What the dialog says ────────────────────────────────────────────────────

const WORDS = {
  video: { one: 'video', link: 'Link to the video', like: 'https://www.youtube.com/watch?v=…', how: 'From YouTube or Vimeo: press Share under the video and copy the link.', heading: 'A tour of our kitchen', name: 'Video' },
  booking: { one: 'booking page', link: 'Link to your booking page', like: 'https://calendly.com/your-name', how: 'From Calendly, Cal.com, Acuity or Google Calendar.', heading: 'Book a time', name: 'Booking page' },
  map: { one: 'map', link: 'Address, or the name of the place', like: '12 Main St, Atlanta, GA', how: 'A link from Google Maps works too.', heading: 'How to find us', name: 'Map' },
};
const NO_BOOKING = 'That is not a link to a booking page on Calendly, Cal.com, Acuity or Google Calendar.';
const WRONG = {
  video: { empty: 'Paste the link to the video first.', not_public: 'That link does not lead to one video. Open the video itself and copy its link.', kind: 'That is not a link to a video on YouTube or Vimeo.', other_site: 'That is not a link to a video on YouTube or Vimeo.', short_map: 'That is a link to a map, not to a video.' },
  booking: { empty: 'Paste the link to your booking page first.', not_public: NO_BOOKING, kind: NO_BOOKING, other_site: NO_BOOKING, short_map: 'This short link does not say where it leads. Open it and copy the long one from the top of the browser.' },
  map: { empty: 'Type the address first.', not_public: 'That is a link to a video, not to a place.', kind: 'That link does not lead to a place. Type the address instead.', other_site: 'That link does not lead to a place on Google Maps. Type the address instead.', short_map: 'This short link does not say where it leads. Type the address instead, or open the link and copy the long one from the top of the browser.' },
};

/** What was typed for a video or a map: { src, tall } or { problem }, in words. */
export function readTyped(kind, typed) {
  const got = embedFrom(typed);
  if (got.error) return { problem: WRONG[kind][got.error] };
  return got.kind === kind ? got : { problem: WRONG[kind].kind };
}

/** What a frame is called when nobody gave it a name. */
const nameFor = (kind, typed) => (kind === 'map' && !/^https?:|^</i.test(typed.trim()) ? `Map: ${typed.trim().replace(/\s+/g, ' ').slice(0, 120)}` : WORDS[kind].name);

// ─── On the page ─────────────────────────────────────────────────────────────

let deps = null, layer = null, spots = [], queued = 0, ids = 0;

/** deps: { state, cfg, owner, modal, setStatus, escapeHtml, isKilnChrome, pageText, mayChange, mayAdd, pushUndoEntry, refreshPublishButton, addSection } */
export function initFrames(d) {
  deps = d;
  layer = document.createElement('div');
  layer.id = 'kiln-frames-layer';
  document.body.appendChild(layer);
  const again = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; place(); }); };
  window.addEventListener('scroll', again, { passive: true, capture: true });
  window.addEventListener('resize', again);
  window.addEventListener('load', refreshFrames);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(again).observe(document.body);
  // A frame that a script puts in later, or a list that was written again.
  new MutationObserver((all) => { if (all.some(m => [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && !deps.isKilnChrome(n) && (n.localName === 'iframe' || n.querySelector?.('iframe'))))) refreshFrames(); }).observe(document.body, { childList: true, subtree: true });
  // A site can say in its own settings that it shows no other website. Said once, where the person sees an empty box.
  document.addEventListener('securitypolicyviolation', (e) => {
    if (/^(?:frame|child|default)-src/.test(e.effectiveDirective || '') && /youtube|vimeo|google|openstreetmap|calendly|cal\.com|acuityscheduling|\.as\.me/.test(e.blockedURI || '')) deps.setStatus('This site’s own security settings keep it from showing videos and maps from other websites. Whoever builds the site can allow it.', 'error');
  });
  refreshFrames();
}

const addressOf = (el) => PLACES.map(p => el.getAttribute(p)).find(v => v && embedKind(v)) || '';

/** Looks again at which videos and maps are on the page and which of them this person can change. */
export function refreshFrames() {
  if (!layer) return;
  let left = null;
  if (!deps.cfg.sandbox) {
    const text = deps.pageText();
    left = new Map();
    if (text) for (const f of framesIn(text)) left.set(f.src, (left.get(f.src) || 0) + 1);
  }
  const seen = new Map();
  spots = [...document.querySelectorAll('iframe')].filter(el => !deps.isKilnChrome(el)).flatMap(el => {
    const src = addressOf(el);
    if (!src) return [];
    const nth = seen.get(src) || 0;
    seen.set(src, nth + 1);
    return (left && nth >= (left.get(src) || 0)) || !deps.mayChange(el) || (embedKind(src) === 'booking' && !deps.owner) ? [] : [{ el, src, nth, kind: embedKind(src) }];
  });
  layer.textContent = '';
  for (const s of spots) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kiln-frame-change';
    b.textContent = `Change ${WORDS[s.kind].one}`;
    b.setAttribute('aria-label', `Change ${WORDS[s.kind].one}: ${s.el.title || embedLink(s.src)}`);
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); changeDialog(s); };
    layer.appendChild(b);
    s.button = b;
  }
  place();
}

function place() {
  for (const s of spots) {
    const r = s.el.getBoundingClientRect(), shown = s.el.isConnected && r.width > 40 && r.height > 30;
    s.button.hidden = !shown;
    if (!shown) continue;
    s.button.style.left = `${Math.max(r.left, 0) + window.scrollX + 8}px`;
    s.button.style.top = `${r.top + window.scrollY + 8}px`;
  }
}

/** One dialog for all kinds, for a new one and for one that is there. `done(what)` closes it. */
function dialog({ kind, now = null, save, remove = null }) {
  const w = WORDS[kind], esc = deps.escapeHtml, fresh = !now;
  const m = deps.modal(`<h3>${fresh ? 'Add a' : 'Change the'} ${w.one}</h3>
    <label>${w.link} <input type="text" id="kiln-frame-link" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(w.like)}" value="${esc(now ? embedLink(now.src) : '')}" aria-describedby="kiln-frame-how"></label>
    <p class="kiln-dim" id="kiln-frame-how">${w.how}</p>
    <div class="kiln-frame-see" hidden></div>
    <label>${fresh ? 'Heading above it, if you want one' : 'What it shows, for people who can’t see it'} <input type="text" id="kiln-frame-name" maxlength="200" placeholder="${esc(w.heading)}" value="${esc(now?.title || '')}"></label>
    <p class="kiln-np-step" id="kiln-frame-say" role="status"></p>
    <div class="kiln-modal-actions">${remove ? '<button class="kiln-btn-ghost kiln-frame-gone">Remove</button>' : ''}<button class="kiln-btn-ghost" data-close>Cancel</button>
      <button class="kiln-btn-publish" id="kiln-frame-go">${fresh ? `Add the ${w.one}` : 'Change it'}</button></div>`);
  const link = m.querySelector('#kiln-frame-link'), name = m.querySelector('#kiln-frame-name'), say = m.querySelector('#kiln-frame-say'), see = m.querySelector('.kiln-frame-see');
  let showing = '', wait = 0;
  const look = () => {
    const got = link.value.trim() ? readTyped(kind, link.value) : {};
    say.textContent = got.problem || '';
    if ((got.src || '') === showing) return;
    showing = got.src || '';
    see.hidden = !showing;
    see.innerHTML = showing ? `<iframe title="The ${w.one} as it will be shown" src="${esc(showing)}" ${FRAME_ATTRS}></iframe>` : '';
    see.classList.toggle('kiln-frame-see--tall', !!got.tall);
    see.classList.toggle('kiln-frame-see--page', kind === 'booking');
  };
  link.oninput = () => { clearTimeout(wait); say.textContent = ''; wait = setTimeout(() => m.isConnected && look(), 600); };
  if (now) look();
  const go = () => {
    clearTimeout(wait);
    const got = readTyped(kind, link.value);
    if (!got.src) { look(); say.textContent = got.problem; link.focus(); return; }
    // The same words again: the frame keeps the very address it has, with what the site chose for its player.
    if (now && link.value.trim() === embedLink(now.src)) { got.src = now.src; delete got.tall; }
    m.remove();
    save({ src: got.src, tall: got.tall, typed: link.value, name: name.value.trim().replace(/\s+/g, ' ') });
  };
  m.querySelector('#kiln-frame-go').onclick = go;
  for (const box of [link, name]) box.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } };
  if (remove) m.querySelector('.kiln-frame-gone').onclick = () => { m.remove(); remove(); };
  link.focus();
}

/** "Add a video", "Add a map", where the person pointed. `put(html, key)` puts the section on the page. */
export function addFrame(kind, { look, plain }, put) {
  dialog({ kind, save: ({ src, tall, typed, name }) => {
    const key = `${kind}_${Date.now().toString(36)}`;
    put(frameSection({ kind, src, tall, title: name || nameFor(kind, typed), heading: name, key, look, plain }), key);
    refreshFrames();
    deps.setStatus(deps.cfg.sandbox ? `The ${WORDS[kind].one} is added for this visit to the demo. On a real site, Publish keeps it.` : `The ${WORDS[kind].one} is on the page. Publish to put it live.`, 'saved');
  } });
}

function changeDialog(s) {
  const { kind, el, src } = s;
  dialog({ kind, now: { src, title: el.title },
    save: ({ src: to, tall, typed, name }) => {
      const title = name || (to === src ? '' : nameFor(kind, typed));
      if (to === src && title === (el.title || '')) return;
      stage(s, { src: to, title, ...(tall !== undefined && kind === 'video' ? { tall } : {}) });
    },
    remove: () => stage(s, null) });
}

/** Shows a change to a frame, and lets it wait for Publish. */
function stage({ el, src, nth, kind }, to) {
  const { state, cfg } = deps, waiting = () => state.pendingStructural;
  const at = PLACES.find(p => embedKind(el.getAttribute(p))), had = { src: el.getAttribute('src'), late: at === 'src' ? null : el.getAttribute(at), title: el.getAttribute('title'), style: el.getAttribute('style') };
  const box = to ? null : boxOf(el, onPage), parent = box?.parentNode, next = box?.nextSibling;
  const put = (name, v) => (v === null ? el.removeAttribute(name) : el.setAttribute(name, v));
  const show = (dir) => {
    if (dir === 'after') {
      if (!to) { box.remove(); return; }
      put('title', to.title);
      if (at !== 'src') put(at, to.src);
      put('style', el.hasAttribute('style') ? shaped(had.style, !!to.tall) : null);
      put('src', to.src);
    } else if (!to) parent.insertBefore(box, next?.parentNode === parent ? next : null);
    else { put('title', had.title); if (at !== 'src') put(at, had.late); put('style', had.style); put('src', had.src); }
  };
  // In a section that waits for Publish itself, the change is made in that section's own text.
  const sec = el.closest('.kiln-added');
  const host = sec && waiting().find(o => (o.op === 'insertAfter' || o.op === 'appendMain') && o.html && o.key && [sec, ...sec.querySelectorAll('[data-cms], [data-cms-repeat]')].some(n => n.getAttribute('data-cms') === o.key || n.getAttribute('data-cms-repeat') === o.key));
  let wait = () => {}, op = null;
  if (cfg.sandbox) { /* nothing is written in the demo */ } else if (host) {
    const was = host.html, now = changeFrame(was, { was: src, nth: [...sec.querySelectorAll('iframe')].filter(f => addressOf(f) === src).indexOf(el), to });
    if (now === null) { deps.setStatus(`The ${WORDS[kind].one} could not be changed. Take the section off the page and add it again.`, 'error'); return; }
    wait = (dir) => { host.html = dir === 'after' ? now : was; };
  } else {
    // Changed once already and not published: still one step, from what the file has.
    const prev = waiting().find(o => o.op === 'frame' && o.to?.src === src && o.shows === el);
    op = { op: 'frame', id: prev?.id || ++ids, was: prev?.was || src, nth: prev ? prev.nth : nth, to: to && { ...to }, kind };
    Object.defineProperty(op, 'shows', { value: el });   // not part of what is written down
    wait = (dir) => {
      const [out, back] = dir === 'after' ? [prev, op] : [op, prev], i = out ? waiting().indexOf(out) : -1;
      if (i !== -1) waiting().splice(i, 1, ...(back ? [back] : [])); else if (back && !waiting().includes(back)) waiting().push(back);
    };
  }
  const step = { frame: { op, node: box || el, run: (dir) => { show(dir); wait(dir); refreshFrames(); return dir === 'before' || to ? el : parent; } } };
  step.frame.run('after');
  deps.pushUndoEntry({ steps: [step] });
  deps.refreshPublishButton();
  deps.setStatus(cfg.sandbox ? `The ${WORDS[kind].one} is ${to ? 'changed' : 'gone'} for this visit to the demo.` : `The ${WORDS[kind].one} is ${to ? 'changed' : 'off the page'}. Publish to put that live.`, 'saved');
}

/** One row of the publish list for a changed frame: { label, parts }. */
export function frameRow(op) {
  const label = WORDS[op.kind]?.name || 'Video';
  return { label, parts: op.to ? [op.to.src === op.was ? { type: 'text', name: 'What it shows', before: '', after: op.to.title } : { type: 'text', name: 'Shows', before: embedLink(op.was), after: embedLink(op.to.src) }]
    : [{ type: 'note', tone: 'remove', text: `Removed: ${embedLink(op.was)}` }] };
}

export const FRAMES_CSS = `
#kiln-frames-layer{position:absolute;top:0;left:0;width:100%;height:0;pointer-events:none;z-index:999996;font-family:var(--kiln-font)}
.kiln-frame-change{position:absolute;pointer-events:auto;background:var(--kiln-accent);color:#fff;border:none;border-radius:999px;min-height:32px;padding:6px 14px;font:600 13px var(--kiln-font);cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.28);white-space:nowrap}
.kiln-frame-change:hover{background:var(--kiln-accent-h)}
.kiln-frame-change:focus-visible{outline:3px solid #fff;outline-offset:2px}
@media(hover:none){.kiln-frame-change{min-height:44px;padding:8px 18px;font-size:14px}}
.kiln-frame-see{margin:12px 0;border-radius:10px;overflow:hidden;background:#f3f4f6}
.kiln-frame-see iframe{display:block;width:100%;max-width:360px;aspect-ratio:16/9;margin:0 auto;border:0}
.kiln-frame-see--tall iframe{max-width:150px;aspect-ratio:9/16}
.kiln-frame-see--page iframe{max-width:100%;aspect-ratio:auto;height:min(38vh,320px)}
.kiln-modal-actions .kiln-frame-gone{margin-right:auto;color:#b42318}
`;
