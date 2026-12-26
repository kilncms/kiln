/**
 * Pictures and links of a page React draws: what the editor knows of them.
 *
 *   <img src={kilnWords.img.src || hero} data-kiln-attrs="…Hero.json#src=/img/src alt=/img/alt" />
 *
 * An address on the page is not always the one in the words file. A picture
 * the code imports has the name its build gave it, `next/image` asks its own
 * server for the picture, and a router puts the app's folder in front of a
 * link. So what a file holds is read from the file before it is changed, and
 * what React asked for ("drawn", in one plain form: asDrawn) is kept beside
 * the edit. That says later whether a page still shows the old address or the
 * new one (isShown), here and in react-live.js.
 *
 * The first half is pure (test/react-attrs.test.js). `appPlaces` is the half
 * with the page in it; main.js hands it what it needs.
 */
import { ATTRS_ATTR, attrsRefs, addressProblem, placeKind } from '../adapters/app-address.js';
import { isWordsFile, appFolder } from '../adapters/words-file.js';
import { SOURCE_ATTR, parseSourceRef } from '../adapters/pointer.js';
import { picturePlace } from '../adapters/pictures.js';
import { drawnProps, reactHas, pressable } from './react-page.js';
import { placeSentence, addressValue, pictureName } from './source-media.js';
import { fullAddress } from './link-dialog.js';
import { inScope } from './image-picker.js';

// ─── What a place is ─────────────────────────────────────────────────────────

/** 'src', 'href' or 'alt' for a reference to a picture or a link of an app, null for words. */
export function kindOfPlace(parsed) {
  return parsed && isWordsFile(parsed.path) ? placeKind(parsed.pointer) : null;
}

const TAGS = { src: 'IMG', alt: 'IMG', href: 'A', page: 'A' };
/** The places an element's mark names: [{ name, kind, ref, parsed }]. Only those that belong on such an element. */
export function placesOf(el) {
  return (attrsRefs(el.getAttribute(ATTRS_ATTR)) || []).filter(a => TAGS[a.name] === el.tagName)
    .map(({ name, ref }) => ({ name, ref, kind: name === 'page' ? 'href' : name, parsed: parseSourceRef(ref) }))
    .filter(a => kindOfPlace(a.parsed) === a.kind);
}

// ─── The address in the file, and the one on the page ────────────────────────

/** What a page has in `src`, `href` or `alt`, in the one form that two builds of the same thing share. */
export function asDrawn(kind, raw) {
  let v = String(raw ?? '');
  if (kind === 'src') {
    // next/image: the picture itself is named in the address of the server that makes it smaller.
    if (/\/_(?:next|vercel)\/image\/?\?/.test(v)) v = new URLSearchParams(v.slice(v.indexOf('?') + 1)).get('url') ?? v;
    return v.replace(/([?&])dpl=[^&#]*&?/, '$1').replace(/[?&]$/, '');   // the build's number, which Vercel adds
  }
  if (kind === 'href') return v.replace(/^([^?#]*[^/?#])\/(?=[?#]|$)/, '$1');   // "/about/" and "/about" are one page
  return v.replace(/\s+/g, ' ').trim();
}

/** What the app's router put in front of the address `was` when it drew `drawn`: '' for nothing, null when that cannot be told. */
function putBefore(was, drawn) {
  const w = asDrawn('href', was), d = asDrawn('href', drawn);
  if (!/^\/(?!\/)/.test(w) || !/^\/(?!\/)/.test(d)) return null;
  if (w === '/') return d === '/' ? '' : d;
  return d.endsWith(w) ? d.slice(0, d.length - w.length) : null;
}

/**
 * Whether a page that has `shown` in this attribute shows `value`, the words
 * file's. `was` and `drawn`: what the file held before, and what a page made
 * of that. A picture of the code's own ('' in the file) is known only by not
 * being the one from before.
 */
export function isShown(kind, value, shown, { was, drawn } = {}) {
  const v = asDrawn(kind, value), s = asDrawn(kind, shown);
  if (kind === 'src' && v === '') return drawn !== undefined && s !== asDrawn(kind, drawn);
  if (v === s) return true;
  if (kind !== 'href' || !/^\/(?!\/)/.test(v)) return false;
  const before = drawn === undefined ? null : putBefore(was, drawn);
  return before === null ? v !== '/' && s.startsWith('/') && s.endsWith(v) : s === asDrawn('href', before + v);
}

/** Whether a page still has what it had before the edit { was, drawn }. Not to be told: yes, so that it is waited for. */
export function isFromBefore(kind, shown, { was, drawn } = {}) {
  if (drawn !== undefined) return asDrawn(kind, shown) === asDrawn(kind, drawn);
  return was === undefined || (kind === 'src' && was === '') || isShown(kind, was, shown);
}

// ─── What may be typed, and where a new picture goes ─────────────────────────

const LINK_HELP = 'This needs to be a web address that starts with https://, an email or phone address, or a page of this site such as /about.';
const PAGE_HELP = 'This link can only lead to a page of this site, such as /about.';
/** Why a link of an app may not lead to `value`, as a sentence, or null. `name`: 'page' for a link that only leads to pages of the app. */
export function linkProblem(name, value) {
  if (name === 'page' && !/^\/(?!\/)[^?#]*$/.test(value)) return PAGE_HELP;
  return addressProblem('href', value) ? (name === 'page' ? PAGE_HELP : LINK_HELP) : null;
}

/** An address as it is meant: "example.com" is a website, except where only a page of the app can stand. */
export const typedAddress = (name, typed) => (name === 'page' ? addressValue(typed) : fullAddress(addressValue(typed)));

/**
 * Where a new picture for the words file `file` goes: { place } or { why,
 * sentence }. In the folder its picture is in now, when that is one the site
 * serves; else (the picture is imported by the code, or is on another site) in
 * `images`, which visitors reach at /images/.
 */
export function newPicturePlace(file, value, paths = null) {
  const publicDir = [appFolder(file), 'public'].filter(Boolean).join('/');
  const at = /^\/(?!\/)/.test(value) ? picturePlace(file, String(value).split(/[?#]/)[0], { publicDir }) : null;
  const folder = at?.folder || `${publicDir}/images`;
  if (!inScope(`${folder}/picture.png`, paths)) return { why: 'scope', sentence: placeSentence('scope', folder) };
  return { place: { kind: 'public', folder, style: 'root', publicDir } };
}

const inList = (parsed) => parsed.pointer.some(p => /^\d+$/.test(p));
/** One description written once for all pictures of a list: describing one would describe them all. `drawn`: what each picture with it shows. */
export function sharedDescription(alt, src, drawn = []) {
  return (!!src && inList(src.parsed) && !inList(alt.parsed)) || new Set(drawn).size > 1;
}

/** How a value of such a place is said in a question or a list. */
export function placeSays(kind, value) {
  if (kind !== 'src') return String(value ?? '');
  return value ? pictureName(value) : 'The picture in the app itself';
}

/** The publish sheet's row for one of these: what it was and what it becomes. `before`: an address that shows the old picture. */
export function sheetParts(kind, { was, value, before = '', after = '' }) {
  if (kind === 'src') return [{ type: 'image', before, after }, { type: 'note', tone: 'plain', beside: true, text: `New picture: ${pictureName(value)}` }];
  return [{ type: 'text', ...(kind === 'href' && { name: 'Link goes to' }), before: was, after: String(value ?? '') }];
}

// ─── On the page ─────────────────────────────────────────────────────────────

const SOLID = 'a, button, input, select, textarea, label, summary, video, audio, iframe, canvas, svg, img, object, embed, [role="button"], [contenteditable]';
const isFixed = (el, doc) => el !== doc.body && el !== doc.documentElement && doc.defaultView?.getComputedStyle(el).position === 'fixed';
/** Is `over` the shade of the fixed box `box`, right after it and no larger? The dark behind a menu covers more than the bar it came from. */
const shades = (box, over) => {
  if (!box || box.nextElementSibling !== over) return false;
  const a = box.getBoundingClientRect(), b = over.getBoundingClientRect();
  return b.width <= a.width + 2 && b.height <= a.height + 2;
};
const fixedBox = (el, doc) => { for (let n = el; n; n = n.parentElement) if (isFixed(n, doc)) return n; return null; };
/**
 * The picture at x, y that lies under something with nothing in it: the shade
 * over a photograph, the empty part of the box that holds the words on it.
 * Null when anything a person can read or press is above it, or something laid over the whole screen, as the dark behind
 * an open menu or a window is: a press there closes that, and is the app's. But for a picture that is fixed itself, with
 * its shade beside it.
 */
export function pictureUnder(doc, x, y, { chrome, ours }) {
  let shade = null;
  for (const el of doc.elementsFromPoint(x, y)) {
    if (el.closest(chrome)) return null;
    if (ours(el)) return !shade || shades(fixedBox(el, doc), shade) ? el : null;
    if (!shade && isFixed(el, doc)) shade = el;
    if (el.matches(SOLID) || [...el.childNodes].some(n => n.nodeType === 3 && /\S/.test(n.data))) return null;
  }
  return null;
}

/**
 * The pictures and links of the page, kept up with as React draws.
 *   o.state, o.saved          the editor's state; what was published and is not built yet (react-live.js keepWords)
 *   o.chrome                  the selector of Kiln's own parts
 *   o.why(parsed)             null when this person may change it, a sentence when not, undefined when it is not offered at all
 *   o.field(ref)              its field, made when it is first heard of
 *   o.read(parsed)            what the file holds there now
 *   o.stage(ref, value)       stages it (an entry, or null for none)
 *   o.toolbar(img, options)   the picture toolbar
 *   o.openLink(el, link)      the toolbar of a link that has no words to click
 *   o.picture(file, parsed, place)   makes a chosen file ready for the site
 *   o.fromFiles(path)         a picture out of the site's files, as an address to show it from, or null
 *   o.paths()                 the folders this person was given, or null
 *   o.busy()                  whether something is open that a click closes first
 *   o.passing(el)             whether a click is on its way to the app and not for the editor
 *   o.keep(ref, was, value)   the file holds `value` already and the running build still draws `was`: shown as `value` from here on
 *   o.show, o.reach, o.unreach, o.hint, o.say, o.leave, o.press
 */
export function appPlaces(o) {
  const { state } = o, doc = document;
  const pictures = new WeakMap();   // <img> → { mark, src, alt }
  const links = new WeakMap();      // <a> → { mark, el, name, ref, parsed }
  const heard = new WeakSet();
  const PLACE = 'kiln-app-place';
  const has = (el, c, on) => { if (el.classList.contains(c) !== on) el.classList.toggle(c, on); };

  /** What was changed and not published, or published and not drawn yet: { value, display? }, or null. */
  const held = (ref, drawn) => state.pendingSource.get(ref) || (o.saved.get(ref)?.was.includes(drawn) ? o.saved.get(ref) : null);

  function dress(el, name, why) {
    has(el, PLACE, true);
    has(el, 'kiln-source-field', true);
    has(el, 'kiln-field', !why);
    has(el, 'kiln-source-locked', !!why);
    if (heard.has(el)) return;
    heard.add(el);
    el.addEventListener('click', clicked);
  }
  function undress(el) {
    el.classList.remove(PLACE, 'kiln-app-link');
    if (el.hasAttribute(SOURCE_ATTR)) return;   // its words are the editor's still
    el.classList.remove('kiln-source-field', 'kiln-field', 'kiln-source-locked', 'kiln-modified', 'kiln-editing');
    if (!el.classList.length) el.removeAttribute('class');
    if (el.title) el.removeAttribute('title');
    o.unreach(el);
  }

  function look() {
    const now = new Map();
    const seen = (p, el, at) => {
      if (!now.has(p.ref)) now.set(p.ref, []);
      const props = drawnProps(el), raw = props ? props[p.kind] : el.getAttribute(p.kind);
      const shown = raw === undefined || raw === null || typeof raw === 'boolean' ? '' : String(raw);
      now.get(p.ref).push({ el, at, attr: p.kind, shown, drawn: asDrawn(p.kind, shown), srcset: props?.srcSet ?? null, sizes: props?.sizes ?? null });
      o.field(p.ref);
    };
    const all = [...doc.querySelectorAll(`[${ATTRS_ATTR}]`)].filter(el => !el.closest(o.chrome) && reactHas(el));
    for (const img of all) {
      if (img.tagName !== 'IMG') continue;
      const places = placesOf(img), src = places.find(p => p.name === 'src'), alt = places.find(p => p.name === 'alt');
      const why = places.length ? o.why(places[0].parsed) : undefined;
      if (why === undefined) { if (pictures.delete(img)) undress(img); continue; }
      const first = pictures.get(img)?.mark !== img.getAttribute(ATTRS_ATTR) || !img.classList.contains(PLACE);
      pictures.set(img, { mark: img.getAttribute(ATTRS_ATTR), src, alt, why });
      dress(img, 'Picture', why);
      if (first) { img.title = why || o.hint((src || alt).parsed); o.reach(img, 'Picture', why); }
      for (const p of places) seen(p, img, img);
    }
    for (const a of all) {
      if (a.tagName !== 'A') continue;
      const p = placesOf(a)[0], why = p ? o.why(p.parsed) : undefined;
      if (why !== null) { if (links.delete(a)) undress(a); continue; }   // a link that cannot be changed is a link
      links.set(a, { ...p, el: a, mark: a.getAttribute(ATTRS_ATTR) });
      const inside = a.matches(`.kiln-source-field[${SOURCE_ATTR}]`) ? a : a.querySelector(`.kiln-field[${SOURCE_ATTR}], img.kiln-field.${PLACE}`);
      if (inside) { if (inside !== a && a.classList.contains(PLACE)) undress(a); } else {
        const first = !a.classList.contains(PLACE);
        dress(a, 'Link', null);
        if (first) { a.title = o.hint(p.parsed); o.reach(a, 'Link', null); }
      }
      has(a, 'kiln-app-link', true);
      seen(p, a, inside || a);
    }
    for (const el of doc.querySelectorAll(`.${PLACE}, .kiln-app-link`)) if (!el.hasAttribute(ATTRS_ATTR)) { pictures.delete(el); links.delete(el); undress(el); }
    for (const [ref, f] of state.sourceFields) if (f.attr) { f.attrEls = now.get(ref) || []; if (f.attrEls.length) { f.drawn = f.attrEls[0].drawn; sync(ref); } }
    // A picture whose toolbar is open went, or shows another one by now: what was typed about it is kept.
    const tb = doc.getElementById('kiln-toolbar');
    if (tb?._kilnPicture && (!tb._kilnFor.isConnected || (tb._kilnMark && tb._kilnMark !== tb._kilnFor.getAttribute(ATTRS_ATTR)))) tb._kilnLeave();
  }

  /** Every element that shows the place `ref`, as it is staged or saved; else as React drew it. */
  function sync(ref) {
    const f = state.sourceFields.get(ref);
    for (const a of f?.attrEls || []) {
      const h = held(ref, a.drawn);
      if (a.attr === 'src') {
        const to = h && h.value !== '' ? h.display || shownFrom(ref, f, h.value) : null;
        if (to ? a.el.getAttribute('src') !== to : a.el.getAttribute('src') !== a.shown) o.show(a.el, to, { src: a.shown, srcset: a.srcset, sizes: a.sizes });
      } else {
        const v = h ? String(h.value) : a.shown;
        if ((a.el.getAttribute(a.attr) ?? '') !== v) a.el.setAttribute(a.attr, v);
      }
      const box = a.attr === 'href' ? a.el : a.at;
      has(box, 'kiln-modified', refsOf(box).some(r => state.pendingSource.has(r)));
    }
  }

  /** An address that shows the picture `value` before the site has it, or null while it is fetched. */
  function shownFrom(ref, f, value) {
    f.displays = f.displays || new Map();
    if (/^https:/i.test(value)) return value;
    if (!f.displays.has(value)) {
      f.displays.set(value, null);
      const place = newPicturePlace(f.parsed.path, value);
      const path = place.place && picturePlace(f.parsed.path, value.split(/[?#]/)[0], { publicDir: place.place.publicDir }).path;
      Promise.resolve(path ? o.fromFiles(path) : null).catch(() => null).then((url) => { f.displays.set(value, url || value); sync(ref); });
    }
    return f.displays.get(value);
  }

  const linkOf = (el) => { const a = el?.closest?.(`a[${ATTRS_ATTR}]`), l = a && links.get(a); return l && l.mark === a.getAttribute(ATTRS_ATTR) ? l : null; };
  /** Every place an element shows, its words among them. */
  function refsOf(el) {
    const p = pictures.get(el), l = el.tagName === 'A' ? links.get(el) : null;
    return [el.getAttribute(SOURCE_ATTR), p?.src?.ref, p?.alt?.ref, l?.ref].filter(Boolean);
  }

  /** What the file holds for a place, read once. When it is not what the page was built with, the page shows it from here on. */
  async function read(p) {
    if (state.sourceBase.has(p.ref)) return;
    const value = String(await o.read(p.parsed) ?? '');
    if (state.sourceBase.has(p.ref)) return;
    state.sourceBase.set(p.ref, value);
    const f = state.sourceFields.get(p.ref);
    if (f?.drawn !== undefined && value !== '' && !isShown(p.kind, value, f.drawn)) { o.keep(p.ref, f.drawn, value); sync(p.ref); }
  }
  const value = (p) => String(state.pendingSource.get(p.ref)?.value ?? state.sourceBase.get(p.ref) ?? '');
  const stage = (ref, v) => o.stage(ref, v === state.sourceBase.get(ref) ? null : v);

  /** A description or an address as typed: staged when it changed and may stand there, else why not is said. */
  function put(p, typed) {
    if (!p || typed === null || typed === undefined || !state.sourceBase.has(p.ref)) return;
    const spaced = (t) => String(t).replace(/\s+/g, ' ').trim();
    const v = p.kind === 'href' ? typedAddress(p.name, typed) : spaced(typed);
    if (v === value(p) || (p.kind !== 'href' && v === spaced(value(p)))) return;   // two spaces in the code are nobody's change
    const no = p.kind === 'href' ? linkProblem(p.name, v) : null;
    if (no) { o.say(`${v ? `“${v.slice(0, 40)}”` : 'That'} was not kept. ${no}`, 'error', { hold: 12000 }); return; }
    stage(p.ref, v);
  }

  async function openPicture(img) {
    const p = pictures.get(img), link = linkOf(img);
    if (!p) return;
    o.leave();
    const all = [p.src, p.alt, link].filter(Boolean);
    if (!all.every(x => state.sourceBase.has(x.ref))) {
      o.say('Reading the picture from the site’s files…', 'saving');
      try { await Promise.all(all.map(read)); } catch (err) {
        console.warn('[kiln] could not read', (p.src || p.alt).parsed.path, err);
        o.say('The file this picture comes from could not be read, so it can’t be changed right now. Reload the page to try again.', 'error', { hold: 9000 });
        return;
      }
      o.say('', 'idle');
    }
    const at = img.isConnected ? img : state.sourceFields.get((p.src || p.alt).ref)?.attrEls[0]?.el;   // drawn anew while it was read
    if (!at || o.busy()) return;
    const f = p.alt && state.sourceFields.get(p.alt.ref);
    const others = f ? f.attrEls.map(a => asDrawn('src', drawnProps(a.el)?.src ?? '')) : [];
    const target = p.src ? newPicturePlace(p.src.parsed.path, value(p.src), o.paths()) : null;
    const part = pressable(at.parentElement);   // the picture has a role of its own while it can be changed
    const tb = o.toolbar(at, {
      label: 'Picture',
      target,
      alt: p.alt && !sharedDescription(p.alt, p.src, others) ? value(p.alt) : null,
      href: link ? { value: value(link), page: link.name === 'page' } : null,
      press: part ? { link: part.matches('a[href]'), go: () => o.press(part) } : null,
      replace: async (file) => {
        const pic = await o.picture(file, p.src.parsed, target.place);
        if (!pic) return false;
        o.stage(p.src.ref, { value: pic.value, display: pic.display, upload: pic.path });
        const field = state.sourceFields.get(p.src.ref);
        (field.displays = field.displays || new Map()).set(pic.value, pic.display);
        o.say('Picture added. Publish to put it on the site.', 'saved');
      },
      done: (alt, href) => { put(p.alt, alt); put(link, href); },
    });
    if (tb) tb._kilnMark = p.mark;
  }

  function clicked(e) {
    const el = e.currentTarget;
    if (o.passing(el) || (!pictures.has(el) && !links.has(el)) || !el.classList.contains(PLACE)) return;
    if (e.metaKey || e.ctrlKey) return;
    const why = pictures.get(el)?.why;
    if (why) { o.say(why, 'idle', { hold: 9000 }); if (!pressable(el)) e.preventDefault(); return; }
    e.preventDefault(); e.stopPropagation();
    const open = doc.getElementById('kiln-toolbar');
    if (open?._kilnFor === el) return;
    if (pictures.has(el)) openPicture(el); else o.openLink(el, links.get(el));
  }

  /** Clicks and the mouse over pictures that lie under a shade. Called before the editor listens for clicks beside an open text. */
  function start() {
    const ours = (el) => pictures.has(el) && el.classList.contains('kiln-field');
    const at = (e) => (e.target.closest?.(`.kiln-field, .kiln-source-locked, ${o.chrome}`) ? null : pictureUnder(doc, e.clientX, e.clientY, { chrome: o.chrome, ours }));
    // The press has to begin over the picture too: a window that goes at the first touch has gone when the click comes.
    let begun = null, from = null, waits = 0;
    doc.addEventListener('pointerdown', (e) => {
      begun = ours(e.target) ? e.target : at(e);   // the picture itself, where the shade comes with the finger
      from = e.pointerType === 'touch' && begun ? [e.clientX, e.clientY] : null;
    }, true);
    // On an iPhone a tap makes a click only on what looks as if it could be pressed, and a shade does not. No click, and still there: it was meant for the picture.
    doc.addEventListener('pointerup', (e) => {
      const at0 = from, img = begun;
      from = null;
      if (!at0 || Math.hypot(e.clientX - at0[0], e.clientY - at0[1]) > 10 || o.busy()) return;
      clearTimeout(waits);
      waits = setTimeout(() => {
        const open = doc.getElementById('kiln-toolbar');
        if (!o.busy() && open?._kilnFor !== img && pictureUnder(doc, at0[0], at0[1], { chrome: o.chrome, ours }) === img && !ours(e.target)) openPicture(img);
      }, 350);
    }, true);
    doc.addEventListener('pointercancel', () => { from = null; }, true);
    doc.addEventListener('click', (e) => {
      clearTimeout(waits);
      if (!e.detail || e.button || e.metaKey || e.ctrlKey || o.busy()) return;   // not a finger or a mouse; or it closes what is open
      const img = at(e);
      if (!img || img !== begun) return;
      e.preventDefault(); e.stopPropagation();
      openPicture(img);
    }, true);
    let over = null, next = 0;
    const mark = (img) => { if (img === over) return; over?.removeAttribute('data-kiln-under'); over = img; img?.setAttribute('data-kiln-under', ''); };
    doc.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; cancelAnimationFrame(next); next = requestAnimationFrame(() => mark(at(e))); }, { passive: true });
  }

  /** Where a changed link leads, which the running app does not know yet; null for a link as it was drawn. */
  function leadsTo(el) {
    const l = linkOf(el), f = l && state.sourceFields.get(l.ref), h = l && held(l.ref, f?.drawn);
    return h ? String(h.value) : null;
  }

  return { look, sync, start, linkOf, read, value, put, leadsTo, refsOf };
}
