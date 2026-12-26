/**
 * "Crop": the part of a picture that stays, chosen on the picture itself.
 *
 * The dialog hands back a new picture file, and whoever opened it puts that in
 * place the way a chosen file goes in place: the crop is one step of Undo, and
 * is published like any other picture. The picture it was made from stays on
 * the site and in its history.
 *
 * The geometry is pure and tested in node. A cut is { x, y, w, h } in the
 * picture's own pixels; `ratio` is width by height, or null for any shape.
 */

const clamp = (n, low, high) => Math.min(Math.max(n, low), high);
/** No cut is narrower or lower than this: a speck is a slip of the finger. */
export const least = (W, H) => Math.min(W, H, Math.max(24, Math.min(W, H) / 12));

/** The largest cut of this shape, in the middle. */
export function largest(W, H, ratio) {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  const w = Math.min(W, H * ratio), h = w / ratio;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** The cut moved, never over the picture's edge. */
export const moved = (c, dx, dy, W, H) => ({ ...c, x: clamp(c.x + dx, 0, W - c.w), y: clamp(c.y + dy, 0, H - c.h) });

/** One corner ('nw', 'ne', 'sw', 'se') pulled; the opposite one stays where it is. */
export function pulled(c, corner, dx, dy, W, H, ratio) {
  const west = corner.includes('w'), north = corner.includes('n'), min = least(W, H);
  const ax = west ? c.x + c.w : c.x, ay = north ? c.y + c.h : c.y;   // the corner that stays
  const roomW = west ? ax : W - ax, roomH = north ? ay : H - ay;
  let w = clamp(c.w + (west ? -dx : dx), Math.min(min, roomW), roomW), h = clamp(c.h + (north ? -dy : dy), Math.min(min, roomH), roomH);
  if (ratio) {
    // Along the way the finger went furthest, then held inside the picture.
    w = Math.abs(w - c.w) >= Math.abs(h - c.h) * ratio ? w : h * ratio;
    w = clamp(w, Math.min(min * Math.max(1, ratio), roomW, roomH * ratio), Math.min(roomW, roomH * ratio));
    h = w / ratio;
  }
  return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}

/** The cut made larger or smaller around its middle (the + and - keys). */
export function grown(c, by, W, H, ratio) {
  const min = least(W, H), shape = ratio || c.w / c.h;
  const w = clamp(c.w * by, Math.min(min * Math.max(1, shape), W, H * shape), Math.min(W, H * shape)), h = w / shape;
  return moved({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h }, 0, 0, W, H);
}

/** In whole pixels, inside the picture. */
export function whole(c, W, H) {
  const x = clamp(Math.round(c.x), 0, W - 1), y = clamp(Math.round(c.y), 0, H - 1);
  return { x, y, w: clamp(Math.round(c.w), 1, W - x), h: clamp(Math.round(c.h), 1, H - y) };
}
/** Is there anything cut off at all? (A pixel at an edge is rounding.) */
export const cutsOff = (c, W, H) => c.w < W - 1.5 || c.h < H - 1.5;

/** The shapes offered. `place`: the shape the page shows the picture in, when that is not the picture's own. */
export function shapesFor(W, H, place, name) {
  const own = W / H, apart = (a, b) => Math.abs(a / b - 1) > 0.03;
  // Asked for by name (a shared link): that shape, or the picture as it is.
  if (name) return [{ name, ratio: place }, { name: 'The whole picture', ratio: own }];
  return [...(place && apart(place, own) ? [{ name: 'As the page shows it', ratio: place }] : []),
    { name: 'Any shape', ratio: null }, { name: 'Square', ratio: 1 }, { name: 'Wide', ratio: 16 / 9 }, { name: 'Tall', ratio: 4 / 5 }];
}

/** A drawing or a moving picture has nothing to gain from it: cropped here it would stand still, or stop being sharp. */
export const canCrop = (address) => !/^data:image\/(?:svg|gif)|\.(?:svg|gif)(?:[?#]|$)/i.test(String(address || ''));

/** The shape a picture is shown in, when its place on the page cuts it ("cover"); null when the place follows the picture. */
export function placeShape(img) {
  const r = img.getBoundingClientRect();
  return r.width > 8 && r.height > 8 && /cover|none/.test(getComputedStyle(img).objectFit) ? r.width / r.height : null;
}

/**
 * Asks which part of `bmp` (an ImageBitmap) stays. Resolves to the cut in
 * whole pixels, or null when the dialog was put away. `place` is a shape to
 * offer first, by the name `named`.
 */
export function askCrop({ modal, bmp, place = null, named, title = 'Crop the picture', button = 'Crop' }) {
  return new Promise((done) => {
    const W = bmp.width, H = bmp.height, shapes = shapesFor(W, H, place, named);
    let ratio = shapes[0].ratio, cut = largest(W, H, ratio), answer = null;
    const m = modal(`<h3>${title}</h3>
      <div class="kiln-crop"><canvas class="kiln-crop-pic" aria-hidden="true"></canvas>
        <div class="kiln-crop-keep" tabindex="0" role="group" aria-roledescription="crop frame" aria-describedby="kiln-crop-how">${['nw', 'ne', 'sw', 'se'].map(c => `<i data-corner="${c}"></i>`).join('')}</div></div>
      <div class="kiln-crop-shapes" role="group" aria-label="Shape">${shapes.map((s, i) => `<button type="button" data-shape="${i}" aria-pressed="${i === 0}">${s.name}</button>`).join('')}</div>
      <p class="kiln-dim" id="kiln-crop-how">Drag the frame to move it, or a corner to change its size.<span class="kiln-crop-keys"> On a keyboard: arrows, + and −.</span></p>
      <div class="kiln-modal-actions"><button class="kiln-btn-ghost" data-close>Cancel</button><button class="kiln-btn-publish" id="kiln-crop-go">${button}</button></div>`, { onClose: () => done(answer) });
    const pic = m.querySelector('.kiln-crop-pic'), keep = m.querySelector('.kiln-crop-keep'), stage = m.querySelector('.kiln-crop');
    const small = Math.min(1, 1400 / Math.max(W, H));
    pic.width = Math.max(1, Math.round(W * small)); pic.height = Math.max(1, Math.round(H * small));
    pic.getContext('2d').drawImage(bmp, 0, 0, pic.width, pic.height);
    stage.style.setProperty('--shape', String(W / H));
    const draw = () => {
      const pc = (n, of) => `${(n / of) * 100}%`;
      Object.assign(keep.style, { left: pc(cut.x, W), top: pc(cut.y, H), width: pc(cut.w, W), height: pc(cut.h, H) });
      const c = whole(cut, W, H);
      keep.setAttribute('aria-label', `What stays: ${c.w} by ${c.h} of ${W} by ${H}`);
    };
    const set = (next) => { cut = next; draw(); };
    draw();
    for (const b of m.querySelectorAll('[data-shape]')) b.onclick = () => {
      ratio = shapes[Number(b.dataset.shape)].ratio;
      for (const o of m.querySelectorAll('[data-shape]')) o.setAttribute('aria-pressed', String(o === b));
      set(largest(W, H, ratio));
    };
    let from = null;
    keep.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      keep.focus({ preventScroll: true });
      keep.setPointerCapture(e.pointerId);
      const r = stage.getBoundingClientRect();
      from = { id: e.pointerId, x: e.clientX, y: e.clientY, cut, corner: e.target.dataset?.corner || '', per: W / r.width };
    });
    keep.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.id) return;
      const dx = (e.clientX - from.x) * from.per, dy = (e.clientY - from.y) * from.per;
      set(from.corner ? pulled(from.cut, from.corner, dx, dy, W, H, ratio) : moved(from.cut, dx, dy, W, H));
    });
    for (const end of ['pointerup', 'pointercancel']) keep.addEventListener(end, () => { from = null; });
    keep.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const step = Math.max(W, H) / (e.shiftKey ? 10 : 50), to = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (to) set(moved(cut, ...to, W, H)); else if (e.key === '+' || e.key === '=') set(grown(cut, 1.08, W, H, ratio)); else if (e.key === '-' || e.key === '_') set(grown(cut, 1 / 1.08, W, H, ratio)); else return;
      e.preventDefault(); e.stopPropagation();
    });
    m.querySelector('#kiln-crop-go').onclick = () => { answer = whole(cut, W, H); m._kilnClose(); };
    keep.focus({ preventScroll: true });
  });
}

/** The cut as a picture file, at the size it has in the original. */
export async function cutOut(bmp, cut, name, canvasToFile) {
  const c = document.createElement('canvas');
  c.width = cut.w; c.height = cut.h;
  c.getContext('2d').drawImage(bmp, cut.x, cut.y, cut.w, cut.h, 0, 0, cut.w, cut.h);
  const { blob, ext, type } = await canvasToFile(c, 0.94);
  const base = (String(name || '').split(/[?#]/)[0].split('/').pop() || '').replace(/\.[^.]+$/, '');
  return new File([blob], `${/^(?:data:|blob:)|^$/.test(String(name || '')) || !base ? 'picture' : base}.${ext}`, { type });
}

export const CROP_CSS = `
.kiln-crop{position:relative;width:min(100%,calc(min(50vh,440px)*var(--shape,1.5)));aspect-ratio:var(--shape,1.5);margin:12px auto;overflow:hidden;border-radius:6px;background:#111827;touch-action:none;-webkit-user-select:none;user-select:none}
.kiln-crop-pic{display:block;width:100%;height:100%}
.kiln-crop-keep{position:absolute;box-sizing:border-box;box-shadow:0 0 0 9999px rgba(8,10,20,.62);outline:2px solid #fff;outline-offset:-2px;cursor:move;touch-action:none}
.kiln-crop-keep:focus-visible{outline:3px solid var(--kiln-accent)}
.kiln-crop-keep i{position:absolute;width:44px;height:44px;touch-action:none}
.kiln-crop-keep i::after{content:"";position:absolute;width:16px;height:16px;border:4px solid #fff;box-sizing:border-box;filter:drop-shadow(0 0 2px rgba(0,0,0,.6))}
.kiln-crop-keep [data-corner=nw]{left:0;top:0;cursor:nwse-resize}.kiln-crop-keep [data-corner=nw]::after{left:0;top:0;border-right:0;border-bottom:0}
.kiln-crop-keep [data-corner=ne]{right:0;top:0;cursor:nesw-resize}.kiln-crop-keep [data-corner=ne]::after{right:0;top:0;border-left:0;border-bottom:0}
.kiln-crop-keep [data-corner=sw]{left:0;bottom:0;cursor:nesw-resize}.kiln-crop-keep [data-corner=sw]::after{left:0;bottom:0;border-right:0;border-top:0}
.kiln-crop-keep [data-corner=se]{right:0;bottom:0;cursor:nwse-resize}.kiln-crop-keep [data-corner=se]::after{right:0;bottom:0;border-left:0;border-top:0}
.kiln-crop-shapes{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
.kiln-crop-shapes button{min-height:34px;padding:6px 14px;border:1.5px solid #d1d5db;border-radius:9px;background:#fff;color:#1f2937;font:600 13px var(--kiln-font);cursor:pointer}
.kiln-crop-shapes button:focus-visible{outline:3px solid var(--kiln-accent);outline-offset:1px}
@media(hover:none){.kiln-crop-keys{display:none}}
@media(hover:none){.kiln-crop-shapes button{min-height:44px;padding-inline:16px}}
.kiln-crop-shapes button[aria-pressed=true]{border-color:var(--kiln-accent);background:#eef2ff;color:#3730a3}
`;
