/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanupIllumination, normalizeRotation, rotatedSize, rotatePixels } from '../src/lib/imageCleanup.ts';

/** 2x3 image whose red channel holds the pixel index (y * 2 + x). */
const indexImage = () => {
  const w = 2, h = 3;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = i;
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
};

const redAt = (img: { data: Uint8ClampedArray; width: number }, x: number, y: number) => img.data[(y * img.width + x) * 4];

test('normalizeRotation and rotatedSize', () => {
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(360), 0);
  assert.deepEqual(rotatedSize(2, 3, 90), { width: 3, height: 2 });
  assert.deepEqual(rotatedSize(2, 3, 180), { width: 2, height: 3 });
});

test('rotatePixels 90 degrees clockwise', () => {
  // Original rows: [0 1] [2 3] [4 5]  ->  clockwise: [4 2 0] [5 3 1]
  const r = rotatePixels(indexImage(), 90);
  assert.equal(r.width, 3);
  assert.equal(r.height, 2);
  assert.deepEqual([0, 1, 2].map(x => redAt(r, x, 0)), [4, 2, 0]);
  assert.deepEqual([0, 1, 2].map(x => redAt(r, x, 1)), [5, 3, 1]);
});

test('rotatePixels 180 and 270 degrees', () => {
  const r180 = rotatePixels(indexImage(), 180);
  assert.deepEqual([redAt(r180, 0, 0), redAt(r180, 1, 0), redAt(r180, 0, 2)], [5, 4, 1]);
  // 270 clockwise: [1 3 5] [0 2 4]
  const r270 = rotatePixels(indexImage(), 270);
  assert.deepEqual([0, 1, 2].map(x => redAt(r270, x, 0)), [1, 3, 5]);
  assert.deepEqual([0, 1, 2].map(x => redAt(r270, x, 1)), [0, 2, 4]);
  // Four quarter turns are the identity
  let img = indexImage() as { data: Uint8ClampedArray; width: number; height: number };
  for (let k = 0; k < 4; k++) img = rotatePixels(img, 90);
  assert.deepEqual(Array.from(img.data), Array.from(indexImage().data));
});

test('cleanupIllumination flattens an uneven background and keeps ink dark', () => {
  const w = 96, h = 96;
  const data = new Uint8ClampedArray(w * h * 4);
  const isInk = (x: number) => x >= 47 && x <= 49;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = isInk(x) ? 30 : Math.round(120 + (x / (w - 1)) * 120); // shadow on the left
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const out = cleanupIllumination({ data, width: w, height: h }, { blockSize: 16 });
  assert.equal(out.width, w);
  let bgSum = 0, bgCount = 0, bgMin = 255, inkSum = 0, inkCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      assert.equal(out.data[i + 3], 255);
      if (isInk(x)) { inkSum += out.data[i]; inkCount++; }
      else { bgSum += out.data[i]; bgCount++; bgMin = Math.min(bgMin, out.data[i]); }
    }
  }
  const bgMean = bgSum / bgCount;
  assert.ok(bgMean > 220, `background mean ${bgMean}`);
  assert.ok(bgMin > 170, `background min ${bgMin}`);
  assert.ok(inkSum / inkCount < 90, `ink mean ${inkSum / inkCount}`);
});

test('cleanupIllumination handles empty images', () => {
  const out = cleanupIllumination({ data: new Uint8ClampedArray(0), width: 0, height: 0 });
  assert.equal(out.data.length, 0);
});
