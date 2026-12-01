/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInkMap, inkMapFromRows, isInk, snapBox, toCellBox, toNormBox } from '../src/lib/ink.ts';

/** RGBA image filled with `bg`, with `fill` applied to the given pixel rectangles. */
function image(width: number, height: number, bg: number, rects: Array<{ x0: number; y0: number; x1: number; y1: number; v: number; a?: number }>) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p += 1) {
    data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = bg;
    data[p * 4 + 3] = 255;
  }
  for (const r of rects) {
    for (let y = r.y0; y <= r.y1; y += 1) {
      for (let x = r.x0; x <= r.x1; x += 1) {
        const q = (y * width + x) * 4;
        data[q] = data[q + 1] = data[q + 2] = r.v;
        data[q + 3] = r.a ?? 255;
      }
    }
  }
  return { data, width, height };
}

const countInk = (m: { cells: Uint8Array }) => m.cells.reduce((s, v) => s + v, 0);

test('buildInkMap downsamples dark pixels relative to the page background', () => {
  const m = buildInkMap(image(100, 100, 255, [{ x0: 20, y0: 20, x1: 39, y1: 39, v: 0 }]), { maxCells: 50 });
  assert.equal(m.scale, 2);
  assert.equal(m.w, 50);
  assert.equal(m.h, 50);
  assert.equal(isInk(m, 10, 10), true);
  assert.equal(isInk(m, 19, 19), true);
  assert.equal(isInk(m, 5, 5), false);
  assert.equal(countInk(m), 100);
});

test('buildInkMap adapts to grey paper and ignores faint marks and transparency', () => {
  const m = buildInkMap(image(40, 40, 200, [
    { x0: 0, y0: 0, x1: 3, y1: 3, v: 100 }, // real ink (100 below the background)
    { x0: 10, y0: 10, x1: 13, y1: 13, v: 170 }, // faint smudge (30 below)
    { x0: 20, y0: 20, x1: 23, y1: 23, v: 0, a: 0 }, // transparent
  ]), { maxCells: 40 });
  assert.equal(m.scale, 1);
  assert.equal(countInk(m), 16);
  assert.equal(isInk(m, 1, 1), true);
  assert.equal(isInk(m, 11, 11), false);
  assert.equal(isInk(m, 21, 21), false);
});

/** A 20x20 cross: horizontal line on row 10 (cols 3-16), vertical line on col 10 (rows 3-16). */
const cross = inkMapFromRows(Array.from({ length: 20 }, (_, y) =>
  Array.from({ length: 20 }, (_, x) => ((y === 10 && x >= 3 && x <= 16) || (x === 10 && y >= 3 && y <= 16) ? '#' : '.')).join('')));

test('toCellBox / toNormBox convert between page and grid coordinates', () => {
  const b = toCellBox({ xmin: 300, ymin: 300, xmax: 700, ymax: 700 }, cross);
  assert.deepEqual(b, { c0: 6, r0: 6, c1: 13, r1: 13 });
  assert.deepEqual(toNormBox(b, cross), { xmin: 300, ymin: 300, xmax: 700, ymax: 700 });
});

test('snapBox grows edges that cut through strokes', () => {
  const snapped = snapBox({ xmin: 300, ymin: 300, xmax: 700, ymax: 700 }, cross, { pad: 0, maxGrow: 500 });
  assert.deepEqual(snapped, { xmin: 150, ymin: 150, xmax: 850, ymax: 850 });
});

test('snapBox limits growth per side', () => {
  const snapped = snapBox({ xmin: 300, ymin: 300, xmax: 700, ymax: 700 }, cross, { pad: 0, maxGrow: 50 });
  assert.deepEqual(snapped, { xmin: 250, ymin: 250, xmax: 750, ymax: 750 });
});

test('snapBox trims blank margins and adds padding', () => {
  assert.deepEqual(snapBox({ xmin: 0, ymin: 0, xmax: 1000, ymax: 1000 }, cross, { pad: 0 }), { xmin: 150, ymin: 150, xmax: 850, ymax: 850 });
  assert.deepEqual(snapBox({ xmin: 0, ymin: 0, xmax: 1000, ymax: 1000 }, cross), { xmin: 135, ymin: 135, xmax: 865, ymax: 865 });
});

test('snapBox clamps to the page and leaves ink-free boxes alone', () => {
  const corner = inkMapFromRows(['##..', '##..', '....', '....']);
  assert.deepEqual(snapBox({ xmin: 0, ymin: 0, xmax: 1000, ymax: 1000 }, corner, { pad: 30 }), { xmin: 0, ymin: 0, xmax: 530, ymax: 530 });
  assert.deepEqual(snapBox({ xmin: 600, ymin: 600, xmax: 900, ymax: 900 }, corner), { xmin: 600, ymin: 600, xmax: 900, ymax: 900 });
  assert.deepEqual(snapBox({ xmin: 500, ymin: 500, xmax: 500, ymax: 900 }, corner), { xmin: 500, ymin: 500, xmax: 500, ymax: 900 });
});
