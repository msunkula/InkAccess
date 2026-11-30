/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxesToSelections, filterDetectionBoxes, mergeDetectionBoxes } from '../src/lib/detection.ts';

test('filterDetectionBoxes keeps plausible diagram boxes', () => {
  assert.deepEqual(filterDetectionBoxes([{ box_2d: [100, 100, 400, 500] }]), [[100, 100, 400, 500]]);
});

test('filterDetectionBoxes drops malformed entries', () => {
  assert.deepEqual(filterDetectionBoxes([{}, { box_2d: null }, { box_2d: [1, 2, 3] }, { box_2d: 'x' }]), []);
});

test('filterDetectionBoxes drops micro-crops, thin lines and extreme aspect ratios', () => {
  const data = [
    { box_2d: [0, 0, 10, 10] }, // micro-crop
    { box_2d: [100, 100, 120, 600] }, // underline (20 high)
    { box_2d: [100, 0, 190, 900] }, // aspect ratio 10
    { box_2d: [0, 100, 900, 190] }, // aspect ratio 0.1
    { box_2d: [200, 200, 230, 260] }, // area 1800 < 2500
  ];
  assert.deepEqual(filterDetectionBoxes(data), []);
});

test('mergeDetectionBoxes merges overlapping and near-adjacent boxes', () => {
  const merged = mergeDetectionBoxes([
    [100, 100, 300, 300],
    [310, 100, 500, 300], // 10 below the first: within the 25 padding
    [700, 700, 900, 900], // far away
  ]);
  assert.deepEqual(merged, [[100, 100, 500, 300], [700, 700, 900, 900]]);
});

test('mergeDetectionBoxes keeps distant boxes separate and in order', () => {
  const boxes = [[0, 0, 100, 100], [500, 500, 600, 600]];
  assert.deepEqual(mergeDetectionBoxes(boxes), boxes);
  assert.deepEqual(mergeDetectionBoxes([]), []);
});

test('boxesToSelections maps [ymin, xmin, ymax, xmax] to bounds with ids', () => {
  const [sel] = boxesToSelections([[10, 20, 30, 40]]);
  assert.deepEqual(sel.bounds, { ymin: 10, xmin: 20, ymax: 30, xmax: 40 });
  assert.deepEqual(sel.points, []);
  assert.equal(typeof sel.id, 'string');
  assert.ok(sel.id.length > 0);
});
