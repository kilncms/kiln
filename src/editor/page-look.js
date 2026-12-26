/**
 * How a page looks from outside: in a search, and as a link somebody sends.
 *
 * Page settings shows both while the words are typed, and the picture of the
 * second is chosen on it. Pictures for shared links are always written as a
 * JPEG of the shape they are shown in, with their full address: the services
 * that read them take no other kind for certain, and none takes a path.
 *
 * `crumbs`, `titleBeside` and `wholeAddress` are pure and tested in node.
 */
import { largest } from './crop-picture.js';

/** The shape a shared link's picture is shown in, and the size asked for. */
export const SHARED = { w: 1200, h: 630 };

/** An address the way a search shows it: “hillbakery.com › blog › one”. */
export function crumbs(address) {
  let u;
  try { u = new URL(address); } catch { return ''; }
  const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  return [u.host.replace(/^www\./, ''), ...u.pathname.split('/').filter(Boolean).map(plain).filter((p, i, all) => i < all.length - 1 || !/^index\.html?$/i.test(p)).map(p => p.replace(/\.html?$/i, ''))].join(' › ');
}

/** The whole address of a file of the site, for a picture that other services fetch. A site on this computer has none: its path is kept. */
export function wholeAddress(path, origin) {
  const own = /^https?:\/\/(?!localhost\b|127\.|\[)[^/]+\.[^/]+$/i.test(String(origin || ''));
  return own && String(path).startsWith('/') ? origin + path : path;
}

/** The title a page built from an entry has when the entry's own is changed: the template's words around it stay. */
export const titleBeside = (shown, was, now) => (was && shown.includes(was) ? shown.replace(was, () => now) : now);

/** The two cards. `picks`: the picture can be chosen here. */
export const lookHtml = ({ picks = false } = {}) => `
  <div class="kiln-look">
    <figure><figcaption>About how Google shows it</figcaption>
      <div class="kiln-look-search"><span class="kiln-look-site"><i class="kiln-look-icon" aria-hidden="true"></i><span><b data-look="site"></b><small data-look="crumbs"></small></span></span>
        <strong data-look="title"></strong><span class="kiln-look-words" data-look="words"></span></div>
      <div class="kiln-look-none" hidden>Search engines leave this page out.</div></figure>
    <figure><figcaption>When somebody shares the link</figcaption>
      <div class="kiln-look-card"><div class="kiln-look-pic"><img alt="" hidden><span>No picture yet</span></div>
        <div class="kiln-look-under"><small data-look="host"></small><strong data-look="sharetitle"></strong><span class="kiln-look-words" data-look="sharewords"></span></div></div>
      ${picks ? '<div class="kiln-look-acts"><button type="button" class="kiln-btn-ghost" data-look-pick>Choose a picture…</button><button type="button" class="kiln-btn-ghost" data-look-off hidden>Take it off</button></div>' : ''}</figure>
  </div>`;

/** Puts `now` on the cards: { title, description, shareTitle, shareDescription, picture, hidden, address, site, icon }. */
export function drawLook(m, now) {
  const say = (name, text) => { const at = m.querySelector(`[data-look="${name}"]`); if (at) at.textContent = text; };
  const host = crumbs(now.address).split(' › ')[0], title = now.title.trim() || host, words = now.description.trim();
  say('site', now.site || host); say('crumbs', crumbs(now.address)); say('host', host);
  say('title', title); say('words', words || 'Google picks some words from the page.');
  say('sharetitle', (now.shareTitle ?? '').trim() || title); say('sharewords', (now.shareDescription ?? '').trim() || words);
  m.querySelector('[data-look="words"]').classList.toggle('kiln-look-missing', !words);
  const icon = m.querySelector('.kiln-look-icon'), at = now.icon ? `url("${String(now.icon).replace(/["\\\n]/g, encodeURIComponent)}")` : '';
  if (icon.style.backgroundImage !== at) icon.style.backgroundImage = at;
  m.querySelector('.kiln-look-search').hidden = !!now.hidden;
  m.querySelector('.kiln-look-none').hidden = !now.hidden;
  const img = m.querySelector('.kiln-look-pic img'), none = m.querySelector('.kiln-look-pic span');
  if (img.getAttribute('src') !== (now.picture || null)) {
    img.onload = () => { img.hidden = false; none.hidden = true; };
    img.onerror = () => { img.hidden = true; none.hidden = false; none.textContent = 'This picture could not be shown'; };
    img.hidden = true; none.hidden = false; none.textContent = now.picture ? '' : 'No picture yet';
    if (now.picture) img.src = now.picture; else img.removeAttribute('src');
  }
  const off = m.querySelector('[data-look-off]'), pick = m.querySelector('[data-look-pick]');
  if (off) off.hidden = !now.picture;
  // Only when it says something else: this runs as somebody leaves a box by pressing this very button, and Safari
  // counts no click on a button whose words were put there anew under the mouse.
  const label = now.picture ? 'Another picture…' : 'Choose a picture…';
  if (pick && pick.textContent !== label) pick.textContent = label;
}

/** The kept part of a picture as a file for shared links: a JPEG, at most 1200 wide, on white where it is see-through. */
export async function sharedFile(bmp, cut = largest(bmp.width, bmp.height, SHARED.w / SHARED.h)) {
  const c = document.createElement('canvas'), by = Math.min(1, SHARED.w / cut.w);
  c.width = Math.max(1, Math.round(cut.w * by)); c.height = Math.max(1, Math.round(cut.h * by));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.86);
  return { url, base64: url.slice(url.indexOf(',') + 1) };
}

export const LOOK_CSS = `
.kiln-look{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr));gap:14px;margin:14px 0}
.kiln-look figure{margin:0;min-width:0}
.kiln-look figcaption{font:600 12px var(--kiln-font);color:#4b5563;margin:0 0 6px}
.kiln-look-search,.kiln-look-none,.kiln-look-card{box-sizing:border-box;border:1.5px solid #e5e7eb;border-radius:12px;background:#fff;text-align:left}
.kiln-look-search{padding:12px;font-family:Arial,sans-serif}
.kiln-look-search[hidden],.kiln-look-none[hidden]{display:none}
.kiln-look-none{padding:22px 12px;color:#4b5563;font:500 13px var(--kiln-font)}
.kiln-look-site{display:flex;align-items:center;gap:8px;min-width:0}
.kiln-look-site>span{min-width:0}
.kiln-look-icon{flex:none;width:26px;height:26px;border-radius:50%;background:#f1f3f4 center/18px no-repeat}
.kiln-look-site b{display:block;font:400 13px/1.3 Arial,sans-serif;color:#202124}
.kiln-look-site small{display:block;font:400 12px/1.3 Arial,sans-serif;color:#4d5156;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kiln-look strong,.kiln-look-words{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.kiln-look-search strong{margin:8px 0 3px;font:400 18px/1.3 Arial,sans-serif;color:#1a0dab}
.kiln-look-search .kiln-look-words{font:400 13px/1.5 Arial,sans-serif;color:#4d5156}
.kiln-look-words.kiln-look-missing{font-style:italic}
.kiln-look-card{overflow:hidden}
.kiln-look-pic{position:relative;aspect-ratio:1200/630;background:#f3f4f6;display:grid;place-items:center;color:#4b5563;font:500 13px var(--kiln-font)}
.kiln-look-pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.kiln-look-pic img[hidden]{display:none}
.kiln-look-under{padding:9px 12px 11px;border-top:1px solid #e5e7eb}
.kiln-look-under small{display:block;font:400 12px/1.4 var(--kiln-font);color:#4b5563}
.kiln-look-under strong{font:600 14px/1.35 var(--kiln-font);color:#111827}
.kiln-look-under .kiln-look-words{font:400 12.5px/1.4 var(--kiln-font);color:#4b5563;-webkit-line-clamp:1}
.kiln-look-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.kiln-look-acts [hidden]{display:none}
@media(hover:none){.kiln-look-acts button{min-height:44px}}
`;
