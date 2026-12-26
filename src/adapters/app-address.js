/**
 * Pictures and link addresses in the words files of a React app.
 *
 *   <img src={kilnWords.img.src} alt={kilnWords.img.alt}
 *        data-kiln-attrs="src/kiln/components/Hero.json#src=/img/src alt=/img/alt" />
 *
 * One mark says for each attribute which place of the words file it comes
 * from. It never speaks of the element's words, which have a mark of their own,
 * so an element can have both. The names are
 *   src    a picture's address
 *   alt    a picture's description
 *   href   where a link leads
 *   page   the same, for a link that can only lead to a page of the app
 *          (TanStack Router's `to`)
 *
 * In the words file such a place is known by its last key, `src`, `href` or
 * `alt`, whatever the app's code calls the thing: { "photo": { "src": "/a.jpg" } }.
 * So whoever writes the file (adapters/react.js, on the service too) knows
 * from the file alone what may stand there. An empty `src` is the picture the
 * code itself brings: `src={kilnWords.img.src || hero}`.
 *
 * A module of its own, without anything else: the reader, the service and the
 * editor all use it.
 */

export const ATTRS_ATTR = 'data-kiln-attrs';

export const ADDRESS_MAX = 2000;
export const PICTURE_ENDING = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i;
// Read by a browser as something else than they look, or as nothing: control characters, and those that change the direction of writing or have no width.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;

/** 'src', 'href' or 'alt' for the place `segs` of a words file, null for words. */
export function placeKind(segs) {
  const last = segs && segs.length > 1 ? String(segs[segs.length - 1]) : '';
  return last === 'src' || last === 'href' || last === 'alt' ? last : null;
}

const fine = (v) => typeof v === 'string' && v.length <= ADDRESS_MAX && !HIDDEN.test(v) && v.trim() === v && !v.includes('\\');

/**
 * May a link lead there? A web address, an email, phone or text message
 * address, a path from the top of the site, or a place on the page. Told by
 * what is allowed, never by what is not: every other scheme is refused.
 */
export function isLinkAddress(v) {
  if (!fine(v) || /\s/.test(v)) return false;
  if (/^https?:\/\//i.test(v)) { try { const u = new URL(v); return !!u.hostname && !u.username && !u.password; } catch { return false; } }
  return /^(?:mailto:|tel:|sms:)[^/]/i.test(v) || /^\/(?!\/)/.test(v) || /^[#?]/.test(v);
}

/** May a picture come from there? A picture file of the site itself, or a web address with https. */
export function isPictureAddress(v) {
  if (!fine(v) || !v) return false;
  if (/^https:\/\//i.test(v)) { try { const u = new URL(v); return !!u.hostname && !u.username && !u.password; } catch { return false; } }
  if (!/^\/(?!\/)/.test(v)) return false;
  const path = v.split(/[?#]/)[0];
  let plain;
  try { plain = decodeURIComponent(path); } catch { return false; }
  return PICTURE_ENDING.test(path) && !plain.includes('\\') && !plain.split('/').some(s => s === '..' || s === '.');
}

/** Why `value` may not stand at a place of this kind, or null. */
export function addressProblem(kind, value) {
  if (kind === 'src') return value === '' || isPictureAddress(value) ? null : 'needs to be a picture on this site';
  if (kind === 'href') return isLinkAddress(value) ? null : 'not a safe URL';
  return null;
}

const MARK = /^([^#?\s]+)#((?:src|alt|href|page)=\/\S+(?: (?:src|alt|href|page)=\/\S+)*)$/;
/**
 * A mark read: [{ name, ref }], `ref` as in data-kiln-source, or null when it is
 * no such mark. A place whose last key is not of the same kind is no address:
 * a mark from a public page can say anything.
 */
export function attrsRefs(mark) {
  const m = MARK.exec(String(mark || ''));
  if (!m) return null;
  const out = [];
  for (const part of m[2].split(' ')) {
    const [name, pointer] = [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)];
    if (out.some(x => x.name === name) || placeKind(pointer.split('/').slice(1)) !== (name === 'page' ? 'href' : name)) return null;
    out.push({ name, ref: `${m[1]}#${pointer}` });
  }
  return out;
}
