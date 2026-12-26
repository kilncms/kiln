/**
 * The look of the button that sends an old form, carried over to the Kiln form that takes its place (main.js
 * swapOldForm).
 *
 * A site colours its buttons in ways the new one would miss: `input[type=submit]` in a WordPress theme, a class or an
 * id in a builder's copy. So the old button is measured as it stands on the page, the new one too, and what differs is
 * written on the new button itself, as a style="…" in the page's file. A third one is measured beside them, which no
 * rule of the site reaches: what the old button has in common with it is the browser's doing and not the site's (each
 * browser draws a plain button in its own way, in its own small letters), and is left out. A button nobody has styled
 * carries nothing: a Kiln form has a plain look of its own (forms-panel.js FORM_LOOK_CSS).
 *
 * lookStyle is pure, and tested in node; the measuring is tested in a browser (scripts/ui-check.mjs "old form").
 */

const SIDES = ['top', 'right', 'bottom', 'left'];
const LETTERS = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-transform'];
/** A colour that shows nothing. */
export const isClear = (c) => !c || c === 'transparent' || /^(rgba|hsla)\(.*,\s*0(\.0+)?\)$/.test(c) || /\/\s*0(\.0+)?%?\s*\)$/.test(c);
const px = (n) => `${Math.round(Math.max(0, n) * 10) / 10}px`;

/** The button of a form that sends it: a submit button first, else the last button in it. None for one that is a picture. */
export function sendButton(form) {
  const all = [...form.querySelectorAll('button, input[type="submit"], input[type="image"], input[type="button"]')];
  const send = all.find(b => b.type === 'submit' || b.type === 'image') || all.at(-1) || null;
  return send && send.type !== 'image' ? send : null;
}

/** The innermost element that holds all the button's words: a builder colours those, and not the button. */
function wordsIn(button) {
  let at = button;
  for (;;) {
    const words = at.textContent.trim(), in_ = words && [...at.children].find(c => c.textContent.trim() === words);
    if (!in_) return at;
    at = in_;
  }
}

/** What a button looks like now, by property. Null for one that is not on the screen. */
export function measureButton(button) {
  const view = button.ownerDocument.defaultView, box = button.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  // Not its look while it waits for the boxes to be filled in, nor a colour on its way to another.
  const was = { off: button.disabled, style: button.getAttribute('style') };
  if (was.off) button.disabled = false;
  button.style.setProperty('transition', 'none', 'important');
  try {
    const c = view.getComputedStyle(button), words = wordsIn(button), w = view.getComputedStyle(words), of = (s, p) => s.getPropertyValue(p).trim();
    const image = of(c, 'background-image');
    const out = { 'background-color': of(c, 'background-color'), 'background-image': /gradient\(/.test(image) && !/url\(/.test(image) ? image : 'none', 'box-shadow': of(c, 'box-shadow'), 'border-radius': of(c, 'border-radius') };
    for (const p of LETTERS) out[p] = of(w, p);
    for (const s of SIDES) {
      const wide = parseFloat(of(c, `border-${s}-width`)) || 0, kind = of(c, `border-${s}-style`);
      out[`border-${s}`] = wide && kind !== 'none' && kind !== 'hidden' ? `${px(wide)} ${kind} ${of(c, `border-${s}-color`)}` : '0';
    }
    // The room round the words. A builder may leave it to the button's size: then it is what lies between the two.
    const pad = Object.fromEntries(SIDES.map(s => [s, parseFloat(of(c, `padding-${s}`)) || 0]));
    if (button.tagName === 'BUTTON' && words.textContent.trim()) {
      const range = button.ownerDocument.createRange(); range.selectNodeContents(words);
      const r = range.getBoundingClientRect(), edge = (s) => parseFloat(of(c, `border-${s}-width`)) || 0;
      if (r.width && r.height) for (const [a, b, room] of [['top', 'bottom', box.height - r.height - edge('top') - edge('bottom')], ['left', 'right', box.width - r.width - edge('left') - edge('right')]]) {
        if (pad[a] + pad[b] < 4 && room > 4) pad[a] = pad[b] = Math.min(room / 2, 48);
      }
    }
    for (const s of SIDES) out[`padding-${s}`] = px(pad[s]);
    const form = button.closest('form')?.getBoundingClientRect().width || 0;
    out.width = form > 0 && box.width >= form * 0.95 ? '100%' : 'auto';
    return out;
  } catch { return null; } finally {
    if (was.off) button.disabled = true;
    if (was.style === null) button.removeAttribute('style'); else button.setAttribute('style', was.style);
  }
}

/** The same button as the browser draws it by itself, without any rule of the site's: measured where the old one stands, and gone again. */
export function measureBare(button) {
  const bare = button.ownerDocument.createElement(button.tagName);
  bare.type = 'submit';
  if (bare.tagName === 'INPUT') bare.value = button.value; else bare.textContent = button.textContent.trim();
  bare.setAttribute('style', 'all:revert !important;position:absolute !important');
  button.after(bare);
  try { return measureButton(bare); } finally { bare.remove(); }
}

const sides = (look, what) => SIDES.map(s => look[`${what}-${s}`]);

/** True for a button with a look of its own: the site has drawn something behind or round its words. `bare`: the browser's own button (measureBare). */
export function hasLook(look, bare) {
  if (!look || !bare) return false;
  const own = (p) => look[p] !== bare[p];
  return (own('background-color') && !isClear(look['background-color'])) || look['background-image'] !== 'none' || (own('box-shadow') && look['box-shadow'] !== 'none')
    || SIDES.some(s => own(`border-${s}`) && look[`border-${s}`] !== '0' && !isClear(look[`border-${s}`].replace(/^\S+ \S+ /, '')));
}

// Carried whoever set them, once there is a look to carry: words that were black by themselves on a yellow button must
// not turn white with the page's, and corners nobody rounded were square.
const ALWAYS = new Set(['color', 'border-radius']);

/** The style="…" that gives a button that looks like `now` the look of `was`: '' when there is nothing to carry. */
export function lookStyle(was, now, bare) {
  if (!now || !hasLook(was, bare)) return '';
  const out = [], own = (p) => was[p] !== bare[p];
  for (const p of ['background-color', 'background-image', ...LETTERS, 'border-radius', 'box-shadow']) if (was[p] && was[p] !== now[p] && (own(p) || ALWAYS.has(p))) out.push(`${p}:${was[p]}`);
  for (const what of ['border', 'padding']) {
    const a = sides(was, what), b = sides(now, what);
    if (a.every((v, i) => v === b[i]) || !SIDES.some(s => own(`${what}-${s}`))) continue;
    if (a.every(v => v === a[0])) out.push(`${what}:${a[0]}`);
    else if (what === 'padding') out.push(`padding:${a[0] === a[2] && a[1] === a[3] ? `${a[0]} ${a[1]}` : a.join(' ')}`);
    else SIDES.forEach((s, i) => out.push(`border-${s}:${a[i]}`));
  }
  if (was.width === '100%' && now.width !== '100%') out.push('width:100%');
  return out.join(';');
}
