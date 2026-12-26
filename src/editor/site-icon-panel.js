/**
 * "Site icon": the small picture in a browser's tab, in a search and on a
 * phone's home screen, chosen by the site's owner and written on every page
 * (every-page.js; one page's part is src/site-icon.js).
 *
 * The three places are shown while it is chosen. The files are made here, in
 * the browser, from the part of the picture that was kept.
 */
import { ICON_FILES, iconPath, withIcon } from '../site-icon.js';
import { WAITS } from '../github.js';
import { changeEveryPage } from './every-page.js';

/** Where `cut` of a picture goes on a square of this size: { x, y, w, h }. A cut that is not square is fitted in whole. */
export function fitted(cut, px) {
  const by = px / Math.max(cut.w, cut.h), w = cut.w * by, h = cut.h * by;
  return { x: (px - w) / 2, y: (px - h) / 2, w, h };
}

/** The kept part drawn on a square. Made smaller by halves: one large step leaves a small icon ragged. */
function drawn(bmp, cut, px, solid) {
  let from = bmp, c = { ...cut };
  const canvas = (w, h) => { const el = document.createElement('canvas'); el.width = Math.max(1, Math.round(w)); el.height = Math.max(1, Math.round(h)); const g = el.getContext('2d'); g.imageSmoothingQuality = 'high'; return [el, g]; };
  while (Math.max(c.w, c.h) > px * 2) {
    const [half, g] = canvas(c.w / 2, c.h / 2);
    g.drawImage(from, c.x, c.y, c.w, c.h, 0, 0, half.width, half.height);
    from = half; c = { x: 0, y: 0, w: half.width, h: half.height };
  }
  const [out, g] = canvas(px, px), at = fitted(c, px);
  if (solid) { g.fillStyle = '#fff'; g.fillRect(0, 0, px, px); }
  g.drawImage(from, c.x, c.y, c.w, c.h, at.x, at.y, at.w, at.h);
  return out.toDataURL('image/png');
}

/** The files of an icon: [{ px, url }], `url` a data address of a PNG. */
export const iconFiles = (bmp, cut) => ICON_FILES.map(({ px, solid }) => ({ px, url: drawn(bmp, cut, px, solid) }));

/**
 * Writes the icon on every page, with its files, as one change.
 * `files` from iconFiles, `stamp` a name of its own for each icon. Answers as
 * changeEveryPage does.
 */
export function saveIconEverywhere({ files, stamp, root = '', ...rest }) {
  const top = String(root).replace(/^\/+|\/+$/g, ''), lead = top ? `${top}/` : '';
  return changeEveryPage({ ...rest, root, change: (text, rel) => withIcon(text, { rel, stamp }), message: (pages) => `New site icon on ${pages} (via Kiln)`,
    along: files.map(({ px, url }) => ({ path: lead + iconPath(stamp, px), base64: url.slice(url.indexOf(',') + 1) })) });
}

/** What the panel says while and after it saves. */
export function iconStep({ step, done, of, pages }) {
  if (step === 'reading') return `Reading page ${done} of ${of}…`;
  if (step === 'waiting') return WAITS;
  if (step === 'committing') return `Saving ${pages} page${pages === 1 ? '' : 's'}…`;
  return 'Finding the pages…';
}
export function iconSaved({ changed, left, of, looked, tooMany, err }) {
  if (tooMany) return 'This site has too many files to change every page at once.';
  if (!changed.length) return left ? 'No page of this site could take an icon.' : 'Every page has this icon already.';
  const n = changed.length, rest = left + (of - looked);
  if (err) return `Saved on ${n} page${n === 1 ? '' : 's'} before the connection failed. Press the button again for the other ${of - looked}.`;
  return `Saved on ${n} page${n === 1 ? '' : 's'} ✓ You can close this. Kiln will say when it is live.${rest ? ` ${rest} page${rest === 1 ? ' was' : 's were'} left as ${rest === 1 ? 'it is' : 'they are'}.` : ''}`;
}

export const iconHtml = `
  <h3>Site icon</h3>
  <div class="kiln-icon-looks">
    <figure><figcaption>In a browser’s tab</figcaption><div class="kiln-icon-tab"><i data-icon="48"></i><span data-icon-title></span><em aria-hidden="true">✕</em></div></figure>
    <figure><figcaption>In a search</figcaption><div class="kiln-icon-search"><b><i data-icon="48"></i></b><span><strong data-icon-site></strong><small data-icon-host></small></span></div></figure>
    <figure><figcaption>On a phone</figcaption><div class="kiln-icon-phone"><i data-icon="180"></i><small data-icon-site></small></div></figure>
  </div>
  <div class="kiln-look-acts"><button type="button" class="kiln-btn-ghost" id="kiln-icon-pick">Choose a picture…</button></div>
  <div class="kiln-modal-actions">
    <button class="kiln-btn-ghost" data-close>Cancel</button>
    <button class="kiln-btn-publish" id="kiln-icon-go" disabled>Save to all pages</button>
  </div>
  <p class="kiln-np-step" id="kiln-icon-status" role="status"></p>`;

/** Shows an icon in its three places. `at(px)` answers the address of the picture for a size, or ''. */
export function showIcon(m, { at, title, site, host }) {
  for (const i of m.querySelectorAll('[data-icon]')) { const a = at(Number(i.dataset.icon)); i.style.backgroundImage = a ? `url("${String(a).replace(/["\\\n]/g, encodeURIComponent)}")` : ''; i.classList.toggle('kiln-icon-none', !a); }
  for (const [name, words] of [['title', title], ['site', site], ['host', host]]) for (const el of m.querySelectorAll(`[data-icon-${name}]`)) el.textContent = words;
}

export const ICON_CSS = `
.kiln-icon-looks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:14px 0}
.kiln-icon-looks figure{margin:0;min-width:0;display:flex;flex-direction:column}
.kiln-icon-looks figcaption{font:600 12px var(--kiln-font);color:#4b5563;margin:0 0 6px}
.kiln-icon-looks figure>div{box-sizing:border-box;flex:1;min-height:104px;border:1.5px solid #e5e7eb;border-radius:12px;overflow:hidden}
.kiln-icon-looks i{display:block;flex:none;background:center/contain no-repeat}
.kiln-icon-looks i.kiln-icon-none{background:#d1d5db;border-radius:4px}
.kiln-icon-tab{display:flex;align-items:flex-end;background:#dee1e6;padding:0 10px;position:relative}
.kiln-icon-tab::before{content:"";position:absolute;inset:auto 0 0;height:34px;background:#fff}
.kiln-icon-tab::after{content:"";position:absolute;left:10px;right:10px;bottom:34px;height:36px;border-radius:9px 9px 0 0;background:#fff}
.kiln-icon-tab>*{position:relative;z-index:1;margin-bottom:44px}
.kiln-icon-tab i{width:16px;height:16px;margin-left:10px}
.kiln-icon-tab span{flex:1;min-width:0;margin-left:8px;font:400 12px/16px Arial,sans-serif;color:#202124;white-space:nowrap;overflow:hidden}
.kiln-icon-tab em{font:400 11px/16px Arial,sans-serif;color:#5f6368;margin:0 10px 44px 6px}
.kiln-icon-search{display:flex;align-items:center;gap:8px;padding:10px;background:#fff}
.kiln-icon-search b{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#f1f3f4}
.kiln-icon-search b i{width:18px;height:18px}
.kiln-icon-search span{min-width:0}
.kiln-icon-search strong{display:block;font:400 13px/1.3 Arial,sans-serif;color:#202124;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.kiln-icon-search small{display:block;font:400 11.5px/1.3 Arial,sans-serif;color:#4d5156;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kiln-icon-phone{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;background:#3f4a63;padding:8px}
.kiln-icon-phone i{width:52px;height:52px;border-radius:12px;background-size:cover}
.kiln-icon-phone small{max-width:100%;background:#3f4a63;font:500 11px/1.3 var(--kiln-font);color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:560px){.kiln-icon-looks{grid-template-columns:1fr;gap:10px}.kiln-icon-looks figure>div{min-height:92px}}
`;
