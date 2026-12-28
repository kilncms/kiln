/**
 * Kiln splice engine.
 *
 * The HTML file in the repo is the source of truth. We never reserialize the
 * document — we parse it with source locations (parse5, the same approach Vite
 * uses for index.html transforms) and splice replacements into the raw text at
 * exact character offsets. Everything outside the edited ranges is preserved
 * byte-for-byte, so diffs stay minimal and hand-authored formatting survives.
 *
 * Editable regions are declared in the HTML itself:
 *   <h1 data-cms="hero_headline">...</h1>      → inner HTML is editable
 *   <img data-cms-attr="src" data-cms="hero_img" src="...">  → attribute value editable
 */

import { parse } from 'parse5';

export const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr']);

// Attribute names the splice engine is allowed to write or overwrite. Anything
// else (on* handlers, style, srcdoc, …) is rejected so an edit can't inject
// script-bearing attributes. data-* is allowed except data-cms* (structural).
const SAFE_ATTRS = new Set(['href', 'src', 'alt', 'title', 'class', 'target', 'rel', 'width', 'height', 'style']);
export function attrNameAllowed(name) {
  if (SAFE_ATTRS.has(name)) return true;
  // data-* is fine (e.g. data-kiln-src/master/tags) except the structural data-cms* set.
  if (/^data-/i.test(name) && !/^data-cms/i.test(name)) return true;
  return false;
}

/**
 * The notice on every page (site-notice.js) is Kiln's own element: it is not
 * one of the page's parts, so it is not counted when the Nth <tag> of a page
 * is looked for. A person who opened the page before it was put there, and
 * publishes after, still means the same part.
 */
export const NOTICE_MARK = 'data-kiln-notice';
export const isNotice = (node) => !!node.attrs?.some(a => a.name === NOTICE_MARK);

/**
 * Defense-in-depth URL scheme sanitization for href/src attribute values.
 * Editor-side staging also sanitizes, but attribute splices bypass DOMPurify,
 * so the engine independently neutralizes dangerous schemes. Allows relative/
 * anchor/query URLs and http:, https:, mailto:, tel: only; everything else
 * (javascript:, data:, vbscript:, obfuscated "java\tscript:") becomes '#'.
 */
export function safeUrl(value) {
  const v = String(value);
  const stripped = v.replace(/[\u0000-\u001f\u007f ]/g, '');
  if (stripped === '' || /^[\/#.?]/.test(stripped)) return v;
  const scheme = stripped.match(/^[a-z][a-z0-9+.-]*:/i);
  if (!scheme) return v;
  return /^(https?|mailto|tel):$/i.test(scheme[0]) ? v : '#';
}

/**
 * Where a new attribute goes in the text of a start tag: before its ">", or before a "/" of its own in front of that. The
 * "/" of <a href=/> is the address, written without quotes (Hugo writes pages small in that way), and stays with it.
 */
export const attrsEnd = (tag) => tag.length - (tag.endsWith('/>') && !/=\s*[^\s"'>]*\/>$/.test(tag) ? 2 : 1);

/**
 * Inline-style values may size and space things (the editor's image resize
 * writes width/height styles) but never smuggle in fetches or behaviors:
 * url(), expression(), @import and friends are rejected wholesale.
 */
export function safeStyle(value) {
  // Decode CSS escapes (\75rl( → url() to a browser) BEFORE matching, so the
  // denylist can't be slipped with `\65xpression(` / `\75rl(`. Then reject the
  // whole value if it still contains any fetch/scripting construct. Also reject
  // a raw backslash — no legitimate inline style Kiln writes needs one, and it
  // removes the entire escape-obfuscation surface.
  const raw = String(value);
  if (raw.includes('\\')) return '';
  if (/url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|binding\s*:|-moz-binding|image-set\s*\(/i.test(raw)) return '';
  return raw;
}

/**
 * Scan raw HTML for data-cms fields.
 * Returns { fields: Map<key, field>, warnings: string[] }
 * field = { key, tag, inner: {start,end}|null, attrs: Map<name,{start,end}>, range: {start,end} }
 */
/** True if any ancestor of `node` carries the given attribute (e.g. data-cms-repeat). */
function ancestorHasAttr(node, attr) {
  for (let p = node.parentNode; p; p = p.parentNode) {
    if (p.attrs && p.attrs.some(a => a.name === attr)) return true;
  }
  return false;
}

/** Where `srcset` and `sizes` stand in a tag, each with the space before it. `attrs` is parse5's map of places. */
export function otherSizes(raw, attrs) {
  return ['srcset', 'sizes'].map((name) => attrs?.[name]).filter(Boolean)
    .map((at) => ({ start: at.startOffset - (/\s/.test(raw[at.startOffset - 1] || '') ? 1 : 0), end: at.endOffset }));
}

export function indexHtml(raw) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  const fields = new Map();
  const warnings = [];

  walk(doc, (node) => {
    if (!node.attrs || !node.sourceCodeLocation) return;
    // data-cms        = click-editable content
    // data-cms-list   = structural splice anchor (prepend target, never editable)
    // data-cms-repeat = container of duplicatable/deletable blocks (staged whole)
    // data-cms-menu   = navigation container (rewritten across pages by menu editor)
    const KINDS = { 'data-cms': 'field', 'data-cms-list': 'list', 'data-cms-repeat': 'repeat', 'data-cms-menu': 'menu' };
    const keyAttr = node.attrs.find(a => KINDS[a.name]);
    if (!keyAttr) return;
    const kind = KINDS[keyAttr.name];
    const key = keyAttr.value;
    if (!key) { warnings.push('empty data-cms attribute ignored'); return; }
    if (fields.has(key)) {
      // Repeated keys inside a data-cms-repeat are expected (every card reuses them);
      // only the splice index dedupes them. Only warn for duplicates OUTSIDE a repeat.
      if (!ancestorHasAttr(node, 'data-cms-repeat')) {
        warnings.push(`duplicate data-cms key "${key}", so the first one is used`);
      }
      return;
    }

    const loc = node.sourceCodeLocation;
    const field = {
      key,
      kind,
      tag: node.tagName,
      range: { start: loc.startOffset, end: loc.endOffset },
      inner: null,
      attrs: new Map(),
      has: new Map(node.attrs.map(a => [a.name, a.value])),   // every attribute with its value as a browser reads it
    };

    if (loc.startTag && !VOID_TAGS.has(node.tagName)) {
      // No explicit end tag (e.g. an unclosed <p> the parser implicitly closed):
      // the element's content runs to wherever the parser ended it.
      const innerEnd = loc.endTag ? loc.endTag.startOffset : loc.endOffset;
      if (innerEnd >= loc.startTag.endOffset) {
        field.inner = { start: loc.startTag.endOffset, end: innerEnd };
      }
    }

    if (loc.startTag) {
      // Where a brand-new attribute can be inserted: just before the start
      // tag's closing '>' (or '/>').
      const tagText = raw.slice(loc.startTag.startOffset, loc.startTag.endOffset);
      field.attrInsert = loc.startTag.startOffset + attrsEnd(tagText);
      if (loc.startTag.attrs) {
        for (const [name, aloc] of Object.entries(loc.startTag.attrs)) {
          const valueRange = attrValueRange(raw, aloc);
          if (valueRange) field.attrs.set(name, valueRange);
        }
      }
    }

    // The other sizes of a picture (srcset) are other files of the same picture, and a browser takes one of them
    // before src: they go when the picture is changed, or visitors would go on seeing the old one.
    if (node.tagName === 'img') field.otherSizes = otherSizes(raw, loc.startTag?.attrs || loc.attrs);

    // Responsive images: if this swappable <img> sits inside a <picture>, record the
    // sibling <source> ranges so a src-swap can strip them. A <source srcset> would
    // otherwise keep serving the old image and shadow the swap on modern browsers.
    if (node.tagName === 'img' && node.attrs.some(a => a.name === 'data-cms-attr')
        && node.parentNode && node.parentNode.tagName === 'picture') {
      field.pictureSources = [];
      for (const sib of node.parentNode.childNodes || []) {
        if (sib.tagName === 'source' && sib.sourceCodeLocation) {
          field.pictureSources.push({
            start: sib.sourceCodeLocation.startOffset,
            end: sib.sourceCodeLocation.endOffset,
          });
        }
      }
    }

    fields.set(key, field);
  });

  return { fields, warnings };
}

/**
 * Given the full attr source range (covers `name="value"`), locate just the
 * value text between the quotes. Handles double/single/unquoted. Returns null
 * for bare attributes with no value.
 */
export function attrValueRange(raw, aloc) {
  const text = raw.slice(aloc.startOffset, aloc.endOffset);
  const eq = text.indexOf('=');
  if (eq === -1) return null;
  let i = eq + 1;
  while (i < text.length && /\s/.test(text[i])) i++;
  const q = text[i];
  if (q === '"' || q === "'") {
    const close = text.lastIndexOf(q);
    if (close <= i) return null;
    return { start: aloc.startOffset + i + 1, end: aloc.startOffset + close, quote: q };
  }
  return { start: aloc.startOffset + i, end: aloc.endOffset, quote: null };
}

/**
 * Produce the splice text for an attribute value, given the source quoting.
 *  - double-quoted source: escape " (and & for correctness); value text only.
 *  - single-quoted source: escape ' and & (so HTML entities like &colon; can't
 *    reconstitute a javascript: scheme after the browser decodes them).
 *  - UNQUOTED source: the range covers a bare value, so a raw splice could break
 *    out of the attribute (e.g. `/y onmouseover=alert(1)`). Emit a fully-escaped,
 *    DOUBLE-QUOTED value INCLUDING the quotes, turning `name=` + this into a
 *    well-formed `name="…"`.
 */
export function emitAttrValue(value, quote) {
  const v = String(value);
  if (quote === "'") return v.replaceAll('&', '&amp;').replaceAll("'", '&#39;');
  if (quote === '"') return v.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  // Unquoted: wrap in double quotes; escape & and " so the value can't break out.
  return '"' + v.replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '"';
}

/**
 * Apply a batch of edits to raw HTML.
 * edits: [{ key, html }]            → replace inner HTML of the keyed element
 *        [{ key, attr, value }]     → replace an attribute value on the keyed element
 * Returns { html, applied: [...keys], skipped: [{key, reason}] }
 *
 * All offsets come from one parse of the input, and splices are applied in
 * descending offset order so earlier ranges stay valid. Overlapping edits
 * (nested data-cms elements edited in the same batch) are detected and the
 * inner one is skipped.
 */
export function applyEdits(raw, edits) {
  const { fields } = indexHtml(raw);
  const splices = [];
  const applied = [];
  const skipped = [];

  for (const edit of edits) {
    const field = fields.get(edit.key);
    if (!field) { skipped.push({ key: edit.key, reason: 'key not found in source' }); continue; }

    if (edit.prepend !== undefined) {
      if (!field.inner) { skipped.push({ key: edit.key, reason: 'element has no editable inner content (void or unclosed)' }); continue; }
      splices.push({ start: field.inner.start, end: field.inner.start, text: String(edit.prepend), key: edit.key });
    } else if (edit.attr !== undefined) {
      // Gate the attribute NAME against a fixed safe set so on* handlers,
      // style, srcdoc, etc. can never be written or overwritten.
      if (!attrNameAllowed(edit.attr)) {
        skipped.push({ key: edit.key, reason: `attribute "${edit.attr}" not allowed` });
        continue;
      }
      // href/src values get scheme-sanitized, style values CSS-sanitized, as
      // defense-in-depth (attribute splices bypass DOMPurify).
      const attrVal = (edit.attr === 'href' || edit.attr === 'src') ? safeUrl(edit.value)
        : edit.attr === 'style' ? safeStyle(edit.value)
        : String(edit.value);
      const range = field.attrs.get(edit.attr);
      if (edit.attr === 'src' && field.otherSizes && field.has.get('src') !== attrVal) {
        for (const at of field.otherSizes) splices.push({ start: at.start, end: at.end, text: '', key: edit.key });
      }
      if (!range) {
        // Attribute doesn't exist in the source yet — insert it into the start tag.
        if (field.attrInsert === undefined) {
          skipped.push({ key: edit.key, reason: `attribute "${edit.attr}" not found` });
          continue;
        }
        const value = attrVal.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
        splices.push({ start: field.attrInsert, end: field.attrInsert, text: ` ${edit.attr}="${value}"`, key: edit.key });
        continue;
      }
      splices.push({ start: range.start, end: range.end, text: emitAttrValue(attrVal, range.quote), key: edit.key });
      // When swapping a <picture>'s <img src>, also delete the sibling <source>
      // elements so they don't keep showing the old image.
      if (edit.attr === 'src' && field.pictureSources) {
        for (const ps of field.pictureSources) {
          splices.push({ start: ps.start, end: ps.end, text: '', key: edit.key });
        }
      }
    } else {
      if (!field.inner) { skipped.push({ key: edit.key, reason: 'element has no editable inner content (void or unclosed)' }); continue; }
      splices.push({ start: field.inner.start, end: field.inner.end, text: String(edit.html), key: edit.key });
    }
  }

  // Reject overlaps: sort ascending, compare neighbours, drop the inner (later-starting) one.
  splices.sort((a, b) => a.start - b.start || a.end - b.end);
  const clean = [];
  for (const s of splices) {
    const prev = clean[clean.length - 1];
    if (prev && s.start < prev.end) {
      skipped.push({ key: s.key, reason: `overlaps edit of "${prev.key}" (nested data-cms), so it was skipped` });
      continue;
    }
    clean.push(s);
  }

  // Apply in descending order so offsets stay valid.
  let out = raw;
  for (const s of [...clean].reverse()) {
    out = out.slice(0, s.start) + s.text + out.slice(s.end);
    applied.push(s.key);
  }

  return { html: out, applied: applied.reverse(), skipped };
}

const inNotice = (node) => { for (let p = node; p; p = p.parentNode) if (isNotice(p)) return true; return false; };

/**
 * Make-editable support: locate the Nth occurrence (0-based, tree order) of a
 * tag in the raw source. Returns { start, end, attrInsert, text } for its start
 * tag, or null. The editor computes the same N against the live DOM (with
 * Kiln-injected elements filtered out), so N lines the two worlds up.
 *
 * `shared` is true when the tag is never closed and the browser made more
 * than one element of it: a mark on it would be on all of them, and a change
 * to one would be written into another.
 */
export function findNthTag(raw, tag, nth) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  const t = String(tag).toLowerCase();
  let i = -1, found = null;
  walk(doc, (node) => {
    if (found || node.tagName !== t || !node.sourceCodeLocation?.startTag || inNotice(node)) return;
    i++;
    if (i === nth) found = node;
  });
  if (!found) return null;
  const loc = found.sourceCodeLocation.startTag;
  const text = raw.slice(loc.startOffset, loc.endOffset);
  return {
    start: loc.startOffset,
    end: loc.endOffset,
    attrInsert: loc.startOffset + attrsEnd(text),
    text,
    innerText: textOf(found),
    shared: sharesItsTag(doc, found),
  };
}

/** True when another element of the page stands for the very same tag in the file. */
function sharesItsTag(doc, node) {
  const at = node.sourceCodeLocation.startTag.startOffset;
  let n = 0;
  walk(doc, (x) => { if (x.sourceCodeLocation?.startTag?.startOffset === at) n++; });
  return n > 1;
}

/** Concatenated text content of a parse5 node (for sanity-matching DOM ↔ source). */
function textOf(node) {
  let out = '';
  walk(node, (n) => { if (n.nodeName === '#text') out += n.value; });
  return out;
}

/**
 * Append HTML just before the Nth <tag>'s closing tag (i.e. at the end of its
 * inner content). Used to add a new section into a container (e.g. <main>).
 * Returns new HTML, or null if the element/end tag can't be located.
 */
export function appendIntoNthTag(raw, tag, nth, html) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  const t = String(tag).toLowerCase();
  let i = -1, found = null;
  walk(doc, (node) => {
    if (found || node.tagName !== t || !node.sourceCodeLocation?.startTag || inNotice(node)) return;
    i++;
    if (i === nth) found = node;
  });
  if (!found || !found.sourceCodeLocation.endTag) return null;
  const at = found.sourceCodeLocation.endTag.startOffset;
  return raw.slice(0, at) + html + raw.slice(at);
}

/**
 * Insert HTML immediately AFTER the Nth <tag>'s closing tag — used to place a
 * new section below an existing one anywhere in the page (not just at the end
 * of <main>). Returns new HTML, or null if the element can't be located.
 */
export function insertAfterNthTag(raw, tag, nth, html) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  const t = String(tag).toLowerCase();
  let i = -1, found = null;
  walk(doc, (node) => {
    if (found || node.tagName !== t || !node.sourceCodeLocation?.startTag || inNotice(node)) return;
    i++;
    if (i === nth) found = node;
  });
  if (!found) return null;
  const loc = found.sourceCodeLocation;
  const at = loc.endTag ? loc.endTag.endOffset : loc.startTag.endOffset;  // void tags: after the start tag
  return raw.slice(0, at) + html + raw.slice(at);
}

/**
 * Insert Kiln annotation attributes into the Nth <tag>'s start tag.
 * attrs must be a pre-built string like ` data-cms="hero_note"`.
 * Returns the new HTML, or null if the element can't be located, or is one of
 * several the browser made of a single tag (see findNthTag).
 */
export function annotateNthTag(raw, tag, nth, attrs) {
  const node = findNthTag(raw, tag, nth);
  if (!node || node.shared) return null;
  return raw.slice(0, node.attrInsert) + attrs + raw.slice(node.attrInsert);
}

/**
 * Remove every Kiln annotation (data-cms*, data-kiln-gallery/events/filters)
 * from the element indexed under `key`. Returns new HTML or null.
 */
const isKilnForm = (n, id) => n.tagName === 'form' && (n.attrs || []).some(a => a.name === 'data-kiln-form' && a.value === id);
const FORM_CONTROLS = new Set(['input', 'select', 'textarea', 'button']);
const formTypeOf = (n) => ((n.attrs || []).find(a => a.name === 'type')?.value || '').toLowerCase();
const isSendButton = (n) => (n.tagName === 'button' ? ['', 'submit'].includes(formTypeOf(n)) : n.tagName === 'input' && ['submit', 'image'].includes(formTypeOf(n)));

/**
 * Whether a <form> has no </form> of its own: HTML pasted by hand that lost it.
 * The parser, as the browser, then puts everything up to the end of the
 * form's parent inside it, or up to the </form> of the next form, whose own
 * <form> it drops.
 */
function neverClosed(raw, form) {
  const loc = form.sourceCodeLocation;
  if (!loc?.startTag || loc.endOffset == null) return false;
  return !loc.endTag || /<form[\s>]/i.test(raw.slice(loc.startTag.endOffset, loc.endOffset));
}

/** Whether the page holds the Kiln form `id` and it is never closed: the editor then takes the rest of the page out of it on screen too (main.js closeFormOnPage). */
export function kilnFormNeverClosed(raw, id) {
  let open = false;
  walk(parse(String(raw || ''), { sourceCodeLocationInfo: true }), (n) => { if (isKilnForm(n, id) && neverClosed(raw, n)) open = true; });
  return open;
}

/**
 * Where a form ends in the file: after its </form>. One that is never closed
 * ends after the part of it that holds its send button (its last field when it
 * has none), so what follows it on the page is not taken for the form.
 */
function formEnd(raw, form) {
  const loc = form.sourceCodeLocation;
  if (!loc || loc.endOffset == null) return null;
  if (!neverClosed(raw, form)) return loc.endOffset;
  let send = null, field = null;
  for (const part of form.childNodes || []) {
    walk(part, (n) => { if (!send && isSendButton(n)) send = part; if (FORM_CONTROLS.has(n.tagName)) field = part; });
  }
  return (send || field)?.sourceCodeLocation?.endOffset ?? loc.startTag.endOffset;
}

/**
 * Replace the Kiln form whose data-kiln-form is `id` (the whole <form> element)
 * with `html`: a form changed in the editor's form panel. Returns new HTML, or
 * null when the page holds no such form.
 */
export function replaceKilnForm(raw, id, html) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  let target = null;
  walk(doc, (n) => { if (!target && isKilnForm(n, id)) target = n; });
  const end = target ? formEnd(raw, target) : null;
  if (end == null) return null;
  return raw.slice(0, target.sourceCodeLocation.startOffset) + html + raw.slice(end);
}

/**
 * Remove the Kiln form whose data-kiln-form is `id`: a form removed in the
 * editor's form panel. The section "Add a form" wrote around it (class
 * kiln-form-section) goes with it when that form is the only form it holds;
 * a form pasted anywhere else goes alone. The section is matched exactly as
 * the editor matches it on screen (section.kiln-form-section), so the file
 * never loses more than the editor showed going: a <div>, or a class that
 * only starts the same way (kiln-form-section-wide), is left where it is. Returns new HTML, or null when the
 * page holds no such form.
 */
export function removeKilnForm(raw, id) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  let target = null;
  walk(doc, (n) => { if (!target && isKilnForm(n, id)) target = n; });
  if (!target) return null;
  let node = target;
  for (let p = target.parentNode; p; p = p.parentNode) {
    if (p.tagName !== 'section' || !((p.attrs || []).find(a => a.name === 'class')?.value || '').split(/\s+/).includes('kiln-form-section')) continue;
    let held = 0;
    walk(p, (n) => { if (n.tagName === 'form') held++; });
    if (held === 1 && p.sourceCodeLocation?.endOffset != null) node = p;
    break;
  }
  const end = node === target ? formEnd(raw, target) : node.sourceCodeLocation.endOffset;
  if (end == null) return null;
  return raw.slice(0, node.sourceCodeLocation.startOffset) + raw.slice(end);
}

/** What a form asks for, as one line: the kind, type and name of each control in it. The editor makes the same line from the page on screen (main.js). */
export const formSign = (controls) => controls.map(([tag, type, name]) => `${String(tag).toLowerCase()}:${String(type || '').toLowerCase()}:${name || ''}`).join('|');

/**
 * The form of the old site at `at` in the page's file: { nth, sign }, its place among the forms that are not Kiln's
 * and what it asks for (formSign). The page may have changed since it was pressed, so the count alone is not trusted:
 * of the forms that ask for the same, the nearest one is it. Returns its node, or null: none asks for the same, or
 * it is never closed, and where it ends would be a guess.
 */
export function findOldForm(raw, at) {
  const forms = [];
  walk(parse(String(raw || ''), { sourceCodeLocationInfo: true }), (n) => { if (n.tagName === 'form' && n.sourceCodeLocation?.startTag && !(n.attrs || []).some(a => a.name === 'data-kiln-form')) forms.push(n); });
  const attr = (n, name) => (n.attrs || []).find(a => a.name === name)?.value;
  const signOf = (form) => { const all = []; walk(form, (n) => { if (FORM_CONTROLS.has(n.tagName)) all.push([n.tagName, attr(n, 'type'), attr(n, 'name')]); }); return formSign(all); };
  const [found] = forms.map((form, i) => ({ form, off: Math.abs(i - at.nth) })).sort((a, b) => a.off - b.off).filter(x => signOf(x.form) === at.sign);
  return found && !neverClosed(raw, found.form) ? found.form : null;
}

/**
 * What stands in the page where the old form at `at` stood, once a Kiln form (`html`) takes its place: { start, end,
 * html }, or null when the file has no such form. A page builder places a form, and gives it its width, by the form's
 * own id and classes, so a <div> keeps those, exactly as the file has them. What the old form showed above its first
 * question (a heading, a line of text) and below its last (a note about privacy) stays too: `keep` answers the
 * elements of it that do, { above, below } (old-form.js wordsKept).
 */
export function oldFormSwap(raw, at, html, keep = () => ({ above: [], below: [] })) {
  const form = findOldForm(raw, at);
  if (!form) return null;
  const { startOffset: start, endOffset: end, attrs = {} } = form.sourceCodeLocation;
  const cut = (loc) => raw.slice(loc.startOffset, loc.endOffset);
  const place = ['id', 'class', 'style'].filter(a => attrs[a]).map(a => ` ${cut(attrs[a])}`).join('');
  const { above, below } = keep(form), part = (list) => list.map(n => `${cut(n.sourceCodeLocation)}\n`).join('');
  return { start, end, html: `<div${place}>\n${part(above)}${html}\n${part(below)}</div>` };
}

/** The same place once the old forms that stood at `gone` (their `nth`s in the file as it was) have given way: each one before it moves it up by one. */
export const oldFormAfter = (at, gone) => ({ ...at, nth: at.nth - gone.filter(n => n < at.nth).length });

/** The page with the old form at `at` replaced (oldFormSwap), every other byte as it was. Null when the file has no such form. */
export function replaceOldForm(raw, at, html, keep) {
  const swap = oldFormSwap(raw, at, html, keep);
  return swap && raw.slice(0, swap.start) + swap.html + raw.slice(swap.end);
}

/**
 * Remove a Kiln-added section from the source: the element carrying
 * data-cms-repeat="key", or its enclosing .kiln-added wrapper if there is one
 * (that's the <section> "Add a gallery or events" writes). A .kiln-added
 * wrapper is also found by the data-cms key of any part in it: a section that
 * is a copy of another may hold no list. Returns new HTML,
 * or null if the key can't be located.
 */
export function removeKilnSection(raw, key) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  let target = null;
  const containsKey = (node) => {
    let hit = false;
    walk(node, (n) => {
      if (hit || !n.attrs) return;
      if (n.attrs.some(a => (a.name === 'data-cms-repeat' || a.name === 'data-cms') && a.value === key)) hit = true;
    });
    return hit;
  };
  walk(doc, (node) => {
    if (target || !node.attrs || !node.sourceCodeLocation?.startTag) return;
    const cls = node.attrs.find(a => a.name === 'class')?.value || '';
    if (/\bkiln-added\b/.test(cls) && containsKey(node)) target = node;
  });
  if (!target) {
    walk(doc, (node) => {
      if (target || !node.attrs || !node.sourceCodeLocation?.startTag) return;
      if (node.attrs.some(a => a.name === 'data-cms-repeat' && a.value === key)) target = node;
    });
  }
  if (!target) return null;
  const loc = target.sourceCodeLocation;
  const start = loc.startTag.startOffset;
  const end = loc.endTag ? loc.endTag.endOffset : loc.startTag.endOffset;
  return raw.slice(0, start) + raw.slice(end);
}

export function removeAnnotations(raw, key) {
  const { fields } = indexHtml(raw);
  const f = fields.get(key);
  if (!f || f.attrInsert === undefined) return null;
  const selfClosing = raw.slice(f.attrInsert, f.attrInsert + 2) === '/>';
  const tagEnd = f.attrInsert + (selfClosing ? 2 : 1);
  const startTag = raw.slice(f.range.start, tagEnd);
  const cleaned = startTag.replace(
    /\s+data-(?:cms(?:-attr|-plain|-repeat|-menu|-list)?|kiln-(?:gallery|events|filters|tags))(?:="[^"]*"|='[^']*'|=[^\s>]+)?/gi, '');
  if (cleaned === startTag) return raw;
  return raw.slice(0, f.range.start) + cleaned + raw.slice(tagEnd);
}

/** Read the current source values for every field (for change detection / cancel). */
export function readValues(raw) {
  const { fields } = indexHtml(raw);
  const values = {};
  for (const [key, f] of fields) {
    values[key] = f.inner ? raw.slice(f.inner.start, f.inner.end) : null;
  }
  return values;
}

/**
 * What each of `edits` would replace, in the same order: the inner HTML of its
 * part, or the attribute's value as a browser reads it ('' when the part has no
 * such attribute). null when the part is not on the page, or holds no words
 * (a picture).
 */
export function wordsUnder(raw, edits, fields = indexHtml(raw).fields) {
  return edits.map(e => {
    const f = fields.get(e.key);
    if (!f) return null;
    if (e.attr !== undefined) return f.has.get(String(e.attr)) ?? '';
    return f.inner ? raw.slice(f.inner.start, f.inner.end) : null;
  });
}

/**
 * Map a URL pathname to candidate repo file paths, most likely first.
 *   '/'           → ['index.html']
 *   '/about/'     → ['about/index.html']
 *   '/about.html' → ['about.html']
 *   '/about'      → ['about.html', 'about/index.html']
 * `root` is an optional repo subdirectory the site is served from (e.g. 'demo').
 */
export function pageFileCandidates(pathname, root = '') {
  let p = pathname;
  try { p = decodeURIComponent(pathname); } catch { /* a stray % is part of the name as it stands */ }
  p = p.replace(/^\/+/, '');
  const prefix = root ? root.replace(/\/+$/, '') + '/' : '';
  if (p === '' ) return [prefix + 'index.html'];
  if (p.endsWith('/')) return [prefix + p + 'index.html'];
  // A dot in the name is no ending of its own: "dr.-smith" is the page dr.-smith.html, at most hosts' short addresses.
  if (/\.(?:html?|xhtml|php|aspx?)$/i.test(p)) return [prefix + p];
  if (p.split('/').pop().includes('.')) return [prefix + p, prefix + p + '.html', prefix + p + '/index.html'];
  return [prefix + p + '.html', prefix + p + '/index.html'];
}

/** The page's own title. An icon drawn in the page (<svg>) can hold a <title> too: that names the icon. */
const isPageTitle = (n) => n.tagName === 'title' && !/svg/i.test(n.namespaceURI || '');
const isDescription = (n) => n.tagName === 'meta' && /^description$/i.test(n.attrs?.find(a => a.name === 'name')?.value || '');
/** Does what a robots line says keep the page out of search engines? */
export const hidesPage = (content) => /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/i.test(String(content || ''));
const isRobots = (n) => n.tagName === 'meta' && /^(?:robots|googlebot)$/i.test(n.attrs?.find(a => a.name === 'name')?.value || '');
const contentOf = (n) => n.attrs?.find(a => a.name === 'content')?.value;
/** A robots line that shows the page again: what kept it out goes, and what else it says stays. */
function shownAgain(content) {
  const says = String(content).split(',').map(s => s.trim()).filter(Boolean), low = says.map(s => s.toLowerCase());
  // “noindex, nofollow” (or “none”) is written as one thing, to keep a page out.
  if (low.every(s => ['noindex', 'nofollow', 'none'].includes(s))) return '';
  return says.filter((s, i) => !['noindex', 'none'].includes(low[i])).join(', ');
}
// What describes the picture itself: another picture has another size, kind and description.
const OF_THE_PICTURE = ['og:image:width', 'og:image:height', 'og:image:type', 'og:image:alt', 'twitter:image:alt', 'twitter:image:width', 'twitter:image:height'];

/**
 * Edit <head> bits: page <title>, meta[name=description], what a shared link
 * shows, and whether search engines may list the page (`hidden`).
 * `ogImage: null` takes the picture off. Splices in place; inserts the meta
 * tag (after <title>) if missing.
 */
export function editHead(raw, { title, description, ogImage, shareTitle, shareDescription, hidden }) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  let titleNode = null, metaDesc = null, headNode = null, ogImgNode = null;
  walk(doc, (n) => {
    if (isPageTitle(n) && !titleNode) titleNode = n;
    if (n.tagName === 'head' && !headNode) headNode = n;
    if (isDescription(n)) metaDesc = n;
    if (n.tagName === 'meta' && n.attrs?.some(a => a.name === 'property' && a.value === 'og:image')) ogImgNode = n;
  });
  const splices = [];
  const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  // What a shared link shows (Facebook, messages, X) is written a second time in the head. Whatever said the same
  // as the page's own title, description or picture goes on saying the same; words of their own stay (shareLines).
  const was = shareLines(doc);
  const put = (n, value) => {
    const loc = n.sourceCodeLocation?.attrs?.content, range = loc && attrValueRange(raw, loc);
    if (range) splices.push({ start: range.start, end: range.end, text: emitAttrValue(value, range.quote) });
  };
  // The panel shows the first line that has words of its own. A second one that says something else again is nobody's
  // to change from there, so it stays.
  const shown = (lines) => lines.find(l => !l.follows)?.value;
  for (const l of was.titles) {
    if (l.follows && title !== undefined) put(l.node, followed(title, was.title, l.value));
    else if (!l.follows && shareTitle !== undefined && l.value === shown(was.titles)) put(l.node, shareTitle);
  }
  for (const l of was.descriptions) {
    if (l.follows && description !== undefined) put(l.node, description);
    else if (!l.follows && shareDescription !== undefined && l.value === shown(was.descriptions)) put(l.node, shareDescription);
  }
  if (ogImage) for (const l of was.pictures) if (l.follows) put(l.node, safeUrl(ogImage));
  /** The whole tag taken out, with the line it stood on. */
  const drop = (n) => {
    const loc = n?.sourceCodeLocation;
    if (!loc) return;
    const before = /(?:\r?\n)?[ \t]*$/.exec(raw.slice(0, loc.startOffset))[0];
    const start = loc.startOffset - (/^[ \t]*(?:\r?\n|$)/.test(raw.slice(loc.endOffset)) ? before.length : 0);
    splices.push({ start, end: loc.endOffset, text: '' });
  };
  const insert = (tag) => {
    const at = titleNode?.sourceCodeLocation?.endOffset ?? headNode?.sourceCodeLocation?.startTag?.endOffset;
    if (at !== undefined) splices.push({ start: at, end: at, text: `\n  ${tag}` });
  };
  const picture = ogImgNode && oneSpace(contentOf(ogImgNode));
  if (ogImage === null) { drop(ogImgNode); drop(was.large); for (const l of was.pictures) if (l.follows) drop(l.node); }
  if (ogImage === null || (ogImage && ogImgNode && safeUrl(ogImage) !== picture)) for (const n of was.ofPicture) drop(n);
  if (hidden !== undefined) {
    const robots = [];
    walk(doc, (n) => { if (isRobots(n) && contentOf(n) !== undefined) robots.push(n); });
    if (hidden && !robots.some(n => hidesPage(contentOf(n)))) {
      const n = robots.find(r => /^robots$/i.test(r.attrs.find(a => a.name === 'name').value));
      if (n) put(n, ['noindex', ...String(contentOf(n)).split(',').map(s => s.trim()).filter(s => s && !/^(?:index|all)$/i.test(s))].join(', '));
      else insert('<meta name="robots" content="noindex" />');
    } else if (!hidden) for (const n of robots) if (hidesPage(contentOf(n))) { const says = shownAgain(contentOf(n)); if (says) put(n, says); else drop(n); }
  }
  if (title !== undefined && titleNode?.sourceCodeLocation?.startTag && titleNode.sourceCodeLocation.endTag) {
    splices.push({ start: titleNode.sourceCodeLocation.startTag.endOffset,
      end: titleNode.sourceCodeLocation.endTag.startOffset, text: esc(title) });
  } else if (title && !titleNode && headNode?.sourceCodeLocation?.startTag) {
    // A page without a title gets one.
    const at = headNode.sourceCodeLocation.startTag.endOffset;
    splices.push({ start: at, end: at, text: `\n  <title>${esc(title)}</title>` });
  }
  if (description !== undefined) {
    if (metaDesc?.sourceCodeLocation) {
      const loc = metaDesc.sourceCodeLocation.attrs?.content;
      if (loc) {
        const range = attrValueRange(raw, loc);
        // Use the safe quoting emitter so an unquoted source attribute (content=foo)
        // gets a properly double-quoted value instead of a splice that can break out.
        if (range) splices.push({ start: range.start, end: range.end, text: emitAttrValue(description, range.quote) });
      } else {
        const at = metaDesc.sourceCodeLocation.startOffset + attrsEnd(raw.slice(metaDesc.sourceCodeLocation.startOffset, metaDesc.sourceCodeLocation.endOffset));
        splices.push({ start: at, end: at, text: ` content="${esc(description)}"` });
      }
    } else if (titleNode?.sourceCodeLocation) {
      const at = titleNode.sourceCodeLocation.endOffset;
      splices.push({ start: at, end: at, text: `\n  <meta name="description" content="${esc(description)}" />` });
    } else if (headNode?.sourceCodeLocation?.startTag) {
      const at = headNode.sourceCodeLocation.startTag.endOffset;
      splices.push({ start: at, end: at, text: `\n  <meta name="description" content="${esc(description)}" />` });
    }
  }
  if (ogImage) {
    const url = safeUrl(ogImage);
    if (ogImgNode?.sourceCodeLocation) {
      const loc = ogImgNode.sourceCodeLocation.attrs?.content;
      const range = loc && attrValueRange(raw, loc);
      if (range) splices.push({ start: range.start, end: range.end, text: emitAttrValue(url, range.quote) });
    } else if (titleNode?.sourceCodeLocation) {
      const at = titleNode.sourceCodeLocation.endOffset;
      // Without this line X shows the link with a small picture, or none.
      splices.push({ start: at, end: at, text: `\n  <meta property="og:image" content="${esc(url)}" />${was.card ? '' : '\n  <meta name="twitter:card" content="summary_large_image" />'}` });
    } else if (headNode?.sourceCodeLocation?.startTag) {
      const at = headNode.sourceCodeLocation.startTag.endOffset;
      splices.push({ start: at, end: at, text: `\n  <meta property="og:image" content="${esc(url)}" />` });
    }
  }
  let out = raw;
  for (const s of splices.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, s.start) + s.text + out.slice(s.end);
  }
  return out;
}

const oneSpace = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const TITLE_METAS = ['og:title', 'twitter:title'], TEXT_METAS = ['og:description', 'twitter:description'], PICTURE_METAS = ['twitter:image', 'twitter:image:src', 'og:image:secure_url'];

/**
 * The lines of the head that say again what a shared link shows, each with
 * whether it `follows` the page's own: the same words, or, for a title, the
 * page's title with or without the site's name behind it ("About" beside
 * "About | Hill Bakery"). A line that does not follow has words of its own.
 */
function shareLines(doc) {
  let title = '', description = '', picture = '';
  const metas = [];
  walk(doc, (n) => {
    if (n.tagName === 'title' && !title && n.namespaceURI !== 'http://www.w3.org/2000/svg') title = oneSpace(n.childNodes?.[0]?.value);
    if (n.tagName !== 'meta') return;
    const at = (name) => n.attrs?.find(a => a.name === name)?.value;
    const name = String(at('property') || at('name') || '').trim().toLowerCase(), value = oneSpace(at('content'));
    if (name === 'description') description = value;
    if (name === 'og:image') picture = value;
    metas.push({ node: n, name, value });
  });
  const pick = (names, follows) => metas.filter(m => names.includes(m.name)).map(m => ({ ...m, follows: follows(m.value) }));
  return { title,
    titles: pick(TITLE_METAS, v => !v || v === title || siteName(title, v) !== null || siteName(v, title) !== null),
    descriptions: pick(TEXT_METAS, v => !v || v === description),
    pictures: pick(PICTURE_METAS, v => v === picture),
    ofPicture: metas.filter(m => OF_THE_PICTURE.includes(m.name)).map(m => m.node), card: metas.some(m => m.name === 'twitter:card'),
    large: metas.find(m => m.name === 'twitter:card' && m.value.toLowerCase() === 'summary_large_image')?.node };   // "show it large", which says nothing once there is no picture
}

/** What stands behind `short` in `long` when that is a divider and a name (" | Hill Bakery"), else null. */
function siteName(long, short) {
  if (!short || !long.startsWith(short)) return null;
  const rest = long.slice(short.length);
  return /^\s*[|·•:–—-]\s+\S/.test(rest) || /^\s+[|·•:–—-]\s*\S/.test(rest) ? rest : null;
}

/** A shared title that followed the old page title, for the new one: with or without the site's name, as it was. */
function followed(next, old, shared) {
  const mine = oneSpace(next), dropped = siteName(old, shared), added = siteName(shared, old);
  if (dropped !== null) return mine.endsWith(dropped) ? mine.slice(0, -dropped.length) : mine;
  return added !== null && !mine.endsWith(added) ? mine + added : mine;
}

/**
 * Read current head bits for prefilling the page-settings panel. `shareTitle`
 * and `shareDescription` are what a shared link says when that is something of
 * its own; null when it says what the page says, or the page has no such line.
 */
export function readHead(raw) {
  const doc = parse(raw, { sourceCodeLocationInfo: true });
  let title = '', description = '', ogImage = '', hidden = false;
  walk(doc, (n) => {
    if (isRobots(n) && hidesPage(contentOf(n))) hidden = true;
    if (!title && isPageTitle(n) && n.childNodes?.[0]?.value) title = n.childNodes[0].value;
    if (isDescription(n)) {
      description = n.attrs.find(a => a.name === 'content')?.value || '';
    }
    if (n.tagName === 'meta' && n.attrs?.some(a => a.name === 'property' && a.value === 'og:image')) {
      ogImage = n.attrs.find(a => a.name === 'content')?.value || '';
    }
  });
  const own = (lines) => lines.find(l => !l.follows)?.value ?? null, share = shareLines(doc);
  return { title, description, ogImage, hidden, shareTitle: own(share.titles), shareDescription: own(share.descriptions) };
}

function walk(node, fn) {
  fn(node);
  const kids = node.childNodes || [];
  for (const child of kids) walk(child, fn);
  // Deliberately DO NOT descend into <template>.content: the browser DOM the
  // editor counts against (getElementsByTagName / querySelectorAll) doesn't
  // either, so descending here would make findNthTag's index diverge and
  // make-editable would annotate the wrong element on a page with a <template>.
}
