/** "Crop" (src/editor/crop-picture.js): the frame never leaves the picture and keeps its shape. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canCrop, cutsOff, grown, largest, least, moved, pulled, shapesFor, whole } from '../src/editor/crop-picture.js';
import { widest } from '../src/srcset.js';

const inside = (c, W, H) => c.x >= -1e-6 && c.y >= -1e-6 && c.x + c.w <= W + 1e-6 && c.y + c.h <= H + 1e-6 && c.w > 0 && c.h > 0;

test('the largest cut of a shape is in the middle', () => {
  assert.deepEqual(largest(800, 600, 1), { x: 100, y: 0, w: 600, h: 600 });
  assert.deepEqual(largest(800, 600, 2), { x: 0, y: 100, w: 800, h: 400 });
  assert.deepEqual(largest(800, 600, null), { x: 0, y: 0, w: 800, h: 600 });
});

test('a corner pulled leaves the opposite one where it is', () => {
  const c = { x: 100, y: 100, w: 400, h: 300 };
  assert.deepEqual(pulled(c, 'se', -100, 50, 800, 600, null), { x: 100, y: 100, w: 300, h: 350 });
  assert.deepEqual(pulled(c, 'nw', 50, 50, 800, 600, null), { x: 150, y: 150, w: 350, h: 250 });
  assert.deepEqual(pulled(c, 'ne', 999, -999, 800, 600, null), { x: 100, y: 0, w: 700, h: 400 });
});

test('whatever is pulled, moved and grown, in any order, the frame stays inside and keeps its shape', () => {
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [W, H] of [[800, 600], [600, 800], [5000, 300], [40, 40], [30, 900], [1, 1]]) for (const ratio of [null, 1, 16 / 9, 4 / 5, 3.2]) {
    let c = largest(W, H, ratio);
    for (let i = 0; i < 400; i++) {
      const dx = (r() - 0.5) * W * 2, dy = (r() - 0.5) * H * 2, how = Math.floor(r() * 6);
      c = how < 4 ? pulled(c, ['nw', 'ne', 'sw', 'se'][how], dx, dy, W, H, ratio) : how === 4 ? moved(c, dx, dy, W, H) : grown(c, 0.7 + r() * 0.6, W, H, ratio);
      assert.ok(inside(c, W, H), JSON.stringify({ W, H, ratio, how, c }));
      if (ratio) assert.ok(Math.abs(c.w / c.h / ratio - 1) < 1e-6, JSON.stringify({ W, H, ratio, c }));
      if (!ratio) assert.ok(Math.min(c.w, c.h) >= Math.min(least(W, H), Math.min(W, H)) * 0.6, JSON.stringify({ W, H, how, c }));
      const p = whole(c, W, H);
      assert.ok(p.x + p.w <= W && p.y + p.h <= H && p.w >= 1 && p.h >= 1 && Number.isInteger(p.w));
    }
  }
});

test('nothing cut off is no crop', () => {
  assert.equal(cutsOff(largest(800, 600, null), 800, 600), false);
  assert.equal(cutsOff(largest(800, 600, 1), 800, 600), true);
});

test('the shape of its place is offered first, and only when the place cuts the picture', () => {
  assert.equal(shapesFor(800, 600, 1)[0].name, 'As the page shows it');
  assert.equal(shapesFor(800, 600, 4 / 3)[0].name, 'Any shape');
  assert.equal(shapesFor(800, 600, null)[0].ratio, null);
  assert.deepEqual(shapesFor(800, 600, 1.9, 'For a shared link'), [{ name: 'For a shared link', ratio: 1.9 }, { name: 'The whole picture', ratio: 800 / 600 }]);
});

test('a drawing and a moving picture are left alone; the widest file is what is cut', () => {
  for (const u of ['/a/logo.svg', '/a/x.GIF?v=2', 'data:image/svg+xml;utf8,x']) assert.equal(canCrop(u), false, u);
  for (const u of ['/a/photo.jpg', 'blob:x', 'data:image/png;base64,x', '/gif/photo.webp']) assert.equal(canCrop(u), true, u);
  assert.equal(widest('/a-400.jpg 400w, /w_1,h_2/a-1600.jpg 1600w, /a-800.jpg 800w'), '/w_1,h_2/a-1600.jpg');
  assert.equal(widest('/a.jpg 1x, /b.jpg 2x'), ''); assert.equal(widest(null), '');
});
