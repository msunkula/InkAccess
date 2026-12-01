/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkMapFromRows } from '../src/lib/ink.ts';
import { inkBoxesToSelections, inkOnlySelections, mergeInkDetections } from '../src/lib/detection.ts';
import type { ManualSelection } from '../src/lib/types.ts';

/** 40x40 page: three text lines and one drawing (axes + diagonal) in the lower half. */
function page() {
  const grid = Array.from({ length: 40 }, () => Array.from({ length: 40 }, () => '.'));
  const set = (x: number, y: number) => { grid[y][x] = '#'; };
  for (const top of [2, 7, 12]) {
    for (let x = 2; x <= 30; x += 1) {
      if (x % 6 === 5) continue;
      set(x, top);
      set(x, top + 1);
    }
  }
  for (let y = 18; y <= 35; y += 1) set(5, y);
  for (let x = 5; x <= 25; x += 1) set(x, 35);
  for (let k = 0; k <= 16; k += 1) set(6 + k, 34 - k);
  return inkMapFromRows(grid.map((r) => r.join('')));
}

const sel = (id: string, xmin: number, ymin: number, xmax: number, ymax: number): ManualSelection => ({
  id,
  points: [],
  bounds: { xmin, ymin, xmax, ymax },
});

test('inkBoxesToSelections flags selections as auto-detected rectangles', () => {
  const [s] = inkBoxesToSelections([{ xmin: 1, ymin: 2, xmax: 3, ymax: 4 }]);
  assert.deepEqual(s.bounds, { xmin: 1, ymin: 2, xmax: 3, ymax: 4 });
  assert.deepEqual(s.points, []);
  assert.equal(s.autoDetected, true);
  assert.ok(s.id.length > 0);
});

test('ink-only detection finds the drawing but not the text lines', () => {
  const found = inkOnlySelections(page());
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].bounds, { xmin: 115, ymin: 440, xmax: 660, ymax: 910 });
  assert.equal(found[0].autoDetected, true);
});

test('model boxes are kept; only drawings they miss are added, in page order', () => {
  const m = page();
  const covered = mergeInkDetections([sel('model', 100, 430, 700, 920)], m);
  assert.deepEqual(covered.map((s) => s.id), ['model']);
  assert.equal(covered[0].autoDetected, undefined);

  // The model only boxed the first text line: the drawing is added after it
  const missed = mergeInkDetections([sel('model', 40, 40, 780, 110)], m);
  assert.equal(missed.length, 2);
  assert.equal(missed[0].id, 'model');
  assert.equal(missed[1].autoDetected, true);
  assert.deepEqual(missed[1].bounds, { xmin: 115, ymin: 440, xmax: 660, ymax: 910 });

  // Sorted top to bottom (a model box below the drawing comes after it)
  const below = mergeInkDetections([sel('low', 100, 950, 900, 990)], m);
  assert.deepEqual(below.map((s) => s.autoDetected === true), [true, false]);
});
