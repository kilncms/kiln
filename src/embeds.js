/**
 * Videos and maps on a page: which frames Kiln puts there, and which it lets an
 * invited editor put there.
 *
 * A frame shows another website inside this one, so a frame of anybody's
 * choosing is never let through (worker/sanitize-guard.js). These are the
 * exceptions, by list: the players of YouTube and Vimeo, and the maps of Google
 * and OpenStreetMap, each only at the address that site gives for being shown
 * inside another. The editor makes such an address from what a person pastes or
 * types (embedFrom), and the service holds a frame to the same list (isEmbed),
 * whoever sent it. No imports: both sides use this file.
 *
 * A booking page is the owner's alone to put on a page or to change: what a
 * visitor types there goes to whoever the page belongs to. The service takes
 * none from an invited editor.
 */

const YOUTUBE = /^(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com$/, GOOGLE = /^(?:www\.|maps\.)?google\.com$/;
const VIDEO = /^[\w-]{11}$/;
/** What an invited editor may put on a page (isEmbed). */
const ANYBODYS = new Set(['video', 'map']);

/** Is this the address of a booking page, or of a calendar shown to everybody? */
function books(u) {
  const p = u.pathname, h = u.hostname;
  if (h === 'calendly.com') return /^\/(?:d\/[\w-]+|[\w.-]+)(?:\/[\w.-]+)?\/?$/.test(p);
  if (h === 'cal.com' || h === 'app.cal.com') return /^\/(?:(?:team|org)\/)?[\w.+-]+(?:\/[\w.+-]+){0,2}\/?$/.test(p);
  if (h === 'app.acuityscheduling.com') return p === '/schedule.php' && /^\d+$/.test(u.searchParams.get('owner') || '');
  if (/^[a-z0-9-]+\.as\.me$/.test(h)) return true;
  if (h === 'calendar.google.com') return (p === '/calendar/embed' && u.searchParams.has('src')) || /^\/calendar\/(?:u\/\d+\/)?appointments\/schedules\/[\w-]+\/?$/.test(p);
  return false;
}
/** What a player may do on the page. Not the camera, the microphone, the place the visitor is, or paying. */
const MAY = new Set(['accelerometer', 'autoplay', 'clipboard-write', 'encrypted-media', 'fullscreen', 'gyroscope', 'picture-in-picture', 'web-share']);
const REFERRER = new Set(['', 'no-referrer', 'no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin']);
/** What a frame may carry beside its address: how it looks, what it is called, and Kiln's own marks. */
const PLAIN = /^(?:class|id|style|title|lang|dir|width|height|loading|hidden|frameborder|scrolling|marginheight|marginwidth|align|aria-[a-z]+|(?:webkit|moz)?allowfullscreen|data-cms|data-cms-attr)$/;

/** Where a site that loads its frames late keeps the address until then. */
const LATER = /^data-(?:src|lazy-src|litespeed-src)$/i;

/** An address as a browser reads it, or null: https only, no name or password in it, and no port of its own. */
function read(address) {
  if (typeof address !== 'string' || address.length > 4000 || /[\u0000-\u0020\u007f-\u009f\\<>"'`]/.test(address)) return null;
  try {
    const u = new URL(address, 'https://site.invalid/');
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && u.hostname !== 'site.invalid' ? u : null;
  } catch { return null; }
}

/** What a frame's address shows: 'video', 'map', 'booking', or '' when it is none of those on the list. */
export function embedKind(address) {
  const u = read(address);
  if (!u) return '';
  const p = u.pathname, q = u.searchParams;
  if (YOUTUBE.test(u.hostname)) return /^\/embed\/(?:[\w-]{11}|videoseries)$/.test(p) ? 'video' : '';
  if (u.hostname === 'player.vimeo.com') return /^\/video\/\d{4,14}$/.test(p) ? 'video' : '';
  if (GOOGLE.test(u.hostname)) return p === '/maps/embed' || p === '/maps/d/embed' || /^\/maps\/embed\/v1\/(?:place|view|directions|streetview|search)$/.test(p) || (/^\/maps\/?$/.test(p) && q.get('output') === 'embed') ? 'map' : '';
  if (u.hostname === 'www.openstreetmap.org') return p === '/export/embed.html' ? 'map' : '';
  return books(u) ? 'booking' : '';
}

/** Is this frame a video or a map, and nothing more? `attrs` is [{ name, value }], as a parser gives them. */
export function isEmbed(attrs) {
  let kind = '';
  const later = attrs.some(a => LATER.test(a.name));
  for (const { name, value } of attrs) {
    const n = String(name).toLowerCase(), v = String(value ?? '');
    if (LATER.test(n)) { kind = embedKind(v); if (!ANYBODYS.has(kind)) return false; }
    else if (n === 'src') { if (later && (v === '' || v === 'about:blank')) continue; kind = embedKind(v); if (!ANYBODYS.has(kind)) return false; }
    else if (n === 'allow') { if (!v.split(';').every(x => !x.trim() || MAY.has(x.trim().toLowerCase()))) return false; }
    else if (n === 'referrerpolicy') { if (!REFERRER.has(v.trim().toLowerCase())) return false; }
    else if (!PLAIN.test(n)) return false;
  }
  return !!kind;
}

/** Seconds from what a shared link says: 90, 90s, 1m30s, 1h2m3s. */
function seconds(t) {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(String(t || ''));
  return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
}

const video = (src, tall = false) => ({ kind: 'video', src, tall });
const map = (src) => ({ kind: 'map', src });
const mapOf = (words) => map(`https://www.google.com/maps?q=${encodeURIComponent(words)}&output=embed`);

/**
 * What a person pasted or typed, as { kind, src, tall? }, or { error } with a
 * word for what is wrong: 'empty', 'short_map' (a shortened link, which only
 * its own site can read), 'other_site', 'not_public' (a channel, a
 * search: no one video). A link is read whether or not it begins with
 * https://, the code a site gives for sharing is read for its address, and
 * words that are no link are a place on the map.
 */
export function embedFrom(typed) {
  let text = String(typed ?? '').replace(/[\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').trim();
  if (!text) return { error: 'empty' };
  const code = /<iframe\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(text);
  if (code) text = (code[1] ?? code[2] ?? code[3] ?? '').replace(/&amp;/g, '&').trim();
  else if (/[<>]/.test(text)) return { error: 'other_site' };
  const link = /^(?:https?:)?\/\//i.test(text) || /^(?:[\w-]+\.)+(?:com|be|org|gl|app|me|google)(?:[/?#]|$)/i.test(text);
  if (!link) return /^[a-z][a-z0-9+.-]*:/i.test(text) && !/\s/.test(text) ? { error: 'other_site' } : text.length > 200 ? { error: 'other_site' } : mapOf(text.replace(/\s+/g, ' '));
  const u = read(text.replace(/^(?:https?:)?\/\//i, 'https://').replace(/^(?!https:)/i, 'https://').replace(/[\s"'<>`\\]/g, c => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`));
  if (!u) return { error: 'other_site' };
  const host = u.hostname.replace(/^www\./, ''), p = u.pathname, q = u.searchParams;
  if (host === 'youtu.be' || YOUTUBE.test(host)) {
    const at = /^\/(?:(embed|shorts|live|v)\/)?([\w-]{11})\/?$/.exec(p), id = host === 'youtu.be' ? at?.[2] : p === '/watch' ? q.get('v') : at?.[1] ? at[2] : '';
    const list = /^[\w-]{10,60}$/.test(q.get('list') || '') ? q.get('list') : '';
    if (!VIDEO.test(id || '')) return list ? video(`https://www.youtube-nocookie.com/embed/videoseries?list=${list}`) : { error: 'not_public' };
    const start = seconds(q.get('t') || q.get('start'));
    return video(`https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`, at?.[1] === 'shorts');
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{4,14})(?:\/([0-9a-f]{6,20}))?\/?$/.exec(p);
    if (!m) return { error: 'not_public' };
    const secret = m[2] || (/^[0-9a-f]{6,20}$/.test(q.get('h') || '') ? q.get('h') : '');
    return video(`https://player.vimeo.com/video/${m[1]}?${secret ? `h=${secret}&` : ''}dnt=1`);
  }
  if (host === 'calendar.app.google') return { error: 'short_map' };
  if (books(new URL(u.pathname + u.search, `https://${host}`))) return { kind: 'booking', src: bookingAddress(host, u) };
  if (host === 'maps.app.goo.gl' || (host === 'goo.gl' && p.startsWith('/maps'))) return { error: 'short_map' };
  if (embedKind(u.href) === 'map') return map(u.href);
  if (GOOGLE.test(host) && (p.startsWith('/maps') || host === 'maps.google.com')) {
    const place = /^\/maps\/(?:place|search)\/([^/@]+)/.exec(p), at = /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/.exec(p);
    const words = q.get('q') || q.get('query') || q.get('destination') || (place && decodeSafe(place[1].replace(/\+/g, ' '))) || (at && `${at[1]},${at[2]}`);
    return words ? mapOf(words.slice(0, 200)) : { error: 'short_map' };
  }
  if (host === 'openstreetmap.org') {
    const m = /^#map=(\d{1,2})\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(u.hash);
    if (!m) return { error: 'short_map' };
    const lat = Number(m[2]), lon = Number(m[3]), wide = 360 / 2 ** Number(m[1]);
    const box = [lon - wide, lat - wide / 2, lon + wide, lat + wide / 2].map(n => n.toFixed(5)).join(',');
    return map(`https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(box)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lon}`)}`);
  }
  return { error: 'other_site' };
}

/** A booking page's address for being shown inside another page. */
function bookingAddress(host, u) {
  const at = new URL(`https://${host}${u.pathname}${u.search}`);
  if (host === 'calendly.com') { at.searchParams.set('embed_type', 'Inline'); at.searchParams.set('embed_domain', '1'); }
  if (host === 'calendar.google.com' && /appointments/.test(u.pathname)) at.searchParams.set('gv', 'true');
  return at.href;
}

/** The other way round: the link or the words a person would paste for a frame that is on the page. */
export function embedLink(address) {
  const u = read(address);
  if (!u || !embedKind(address)) return String(address || '');
  const q = u.searchParams, start = seconds(q.get('start'));
  if (YOUTUBE.test(u.hostname)) {
    const id = u.pathname.slice('/embed/'.length);
    return id === 'videoseries' ? `https://www.youtube.com/playlist?list=${q.get('list') || ''}` : `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}`;
  }
  if (u.hostname === 'player.vimeo.com') return `https://vimeo.com/${u.pathname.slice('/video/'.length)}${/^[0-9a-f]{6,20}$/.test(q.get('h') || '') ? `/${q.get('h')}` : ''}`;
  if (u.hostname === 'calendly.com') { q.delete('embed_type'); q.delete('embed_domain'); return u.href; }
  return books(u) ? u.href : q.get('q') || u.href;
}

function decodeSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }

/** What a new frame carries beside its address and its name. */
export const FRAME_ATTRS = 'loading="lazy" allow="fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"';
