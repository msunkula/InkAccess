/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkMapFromRows } from '../src/lib/ink.ts';
import {
  findInkRegions,
  classifyRegions,
  longestStroke,
  medianLineHeight,
  iou,
  coverage,
  extraDrawingBoxes,
  textLineBoxes,
  defaultLayout,
  assignRows,
} from '../src/lib/layout.ts';

/**
 * 40x40 synthetic page: three handwriting lines (2 cells tall), a speck, and a drawing
 * (vertical axis, horizontal axis and a diagonal curve) in the lower half.
 */
function syntheticPage() {
  const grid = Array.from({ length: 40 }, () => Array.from({ length: 40 }, () => '.'));
  const set = (x: number, y: number) => { grid[y][x] = '#'; };
  for (const top of [2, 7, 12]) {
    for (let x = 2; x <= 30; x += 1) {
      if (x % 6 === 5) continue; // word gaps (1 cell, merged by dilation)
      set(x, top);
      set(x, top + 1);
    }
  }
  set(38, 5); // speck (far enough from the lines not to merge after dilation)
  for (let y = 18; y <= 35; y += 1) set(5, y); // vertical axis
  for (let x = 5; x <= 25; x += 1) set(x, 35); // horizontal axis
  for (let k = 0; k <= 16; k += 1) set(6 + k, 34 - k); // diagonal
  return inkMapFromRows(grid.map((r) => r.join('')));
}

test('findInkRegions separates lines, specks and drawings in reading order', () => {
  const m = syntheticPage();
  const regions = findInkRegions(m);
  assert.equal(regions.length, 5);
  assert.deepEqual(regions.map((r) => r.box), [
    { c0: 2, r0: 2, c1: 30, r1: 3 },
    { c0: 38, r0: 5, c1: 38, r1: 5 },
    { c0: 2, r0: 7, c1: 30, r1: 8 },
    { c0: 2, r0: 12, c1: 30, r1: 13 },
    { c0: 5, r0: 18, c1: 25, r1: 35 },
  ]);
  assert.equal(medianLineHeight(regions), 2);
});

test('classifyRegions labels text lines, noise and drawings', () => {
  const m = syntheticPage();
  const kinds = classifyRegions(m, findInkRegions(m)).map((r) => r.kind);
  assert.deepEqual(kinds, ['text', 'noise', 'text', 'text', 'drawing']);
  const drawing = findInkRegions(m)[4];
  assert.deepEqual(longestStroke(m, drawing.box), { horizontal: 21, vertical: 18 });
});

test('a short box with a long straight stroke is still a drawing', () => {
  // Lines 2 cells tall (separated by 3 blank rows so dilation keeps them apart);
  // a 4-cell tall region with a long horizontal axis
  const rows = [
    '##########..........',
    '##########..........',
    '....................',
    '....................',
    '....................',
    '..........##########',
    '..........##########',
    '....................',
    '....................',
    '....................',
    '#...................',
    '#...................',
    '#...................',
    '###############.....',
  ];
  const m = inkMapFromRows(rows);
  const classified = classifyRegions(m, findInkRegions(m));
  assert.deepEqual(classified.map((r) => r.kind), ['text', 'text', 'drawing']);
});

test('iou and coverage', () => {
  const a = { xmin: 0, ymin: 0, xmax: 100, ymax: 100 };
  assert.equal(iou(a, a), 1);
  assert.equal(iou(a, { xmin: 200, ymin: 200, xmax: 300, ymax: 300 }), 0);
  assert.ok(Math.abs(iou(a, { xmin: 50, ymin: 0, xmax: 150, ymax: 100 }) - 1 / 3) < 1e-9);
  assert.equal(coverage({ xmin: 10, ymin: 10, xmax: 20, ymax: 20 }, a), 1);
});

test('extraDrawingBoxes adds drawings the model missed, and only those', () => {
  const m = syntheticPage();
  assert.deepEqual(extraDrawingBoxes(m, []), [{ xmin: 115, ymin: 440, xmax: 660, ymax: 910 }]);
  assert.deepEqual(extraDrawingBoxes(m, [{ xmin: 100, ymin: 430, xmax: 700, ymax: 920 }]), []);
  assert.deepEqual(extraDrawingBoxes(m, [{ xmin: 0, ymin: 0, xmax: 1000, ymax: 1000 }]), [], 'inside a known box');
  assert.equal(extraDrawingBoxes(m, [{ xmin: 0, ymin: 0, xmax: 100, ymax: 100 }]).length, 1);
  assert.deepEqual(extraDrawingBoxes(m, [], { minSize: 600 }), []);
  assert.equal(textLineBoxes(m).length, 3);
});

test('defaultLayout: width from the box, wrap for narrow figures beside text', () => {
  assert.deepEqual(defaultLayout({ xmin: 100, ymin: 100, xmax: 900, ymax: 400 }), { width: 80, align: 'center', wrap: false });
  const line = (xmin: number, xmax: number) => ({ xmin, ymin: 150, xmax, ymax: 200 });
  assert.deepEqual(defaultLayout({ xmin: 50, ymin: 100, xmax: 400, ymax: 300 }, [line(450, 950)]), { width: 40, align: 'left', wrap: true });
  assert.deepEqual(defaultLayout({ xmin: 50, ymin: 100, xmax: 400, ymax: 300 }, []), { width: 40, align: 'center', wrap: false });
  assert.deepEqual(defaultLayout({ xmin: 620, ymin: 100, xmax: 950, ymax: 300 }, [line(50, 600)]), { width: 30, align: 'right', wrap: true });
  assert.deepEqual(defaultLayout({ xmin: 450, ymin: 100, xmax: 550, ymax: 300 }, [line(50, 400)]), { width: 30, align: 'center', wrap: false });
  // Text far above the figure does not count as "beside"
  assert.deepEqual(defaultLayout({ xmin: 50, ymin: 500, xmax: 400, ymax: 700 }, [line(450, 950)]), { width: 40, align: 'center', wrap: false });
});

test('assignRows groups consecutive figures that sit side by side', () => {
  const rows = assignRows([
    { id: 'a', box: { xmin: 100, ymin: 100, xmax: 400, ymax: 400 } },
    { id: 'b', box: { xmin: 550, ymin: 120, xmax: 900, ymax: 380 } },
    { id: 'c', box: { xmin: 100, ymin: 500, xmax: 900, ymax: 800 } },
  ]);
  assert.equal(rows.get('a'), 'row-a');
  assert.equal(rows.get('b'), 'row-a');
  assert.equal(rows.has('c'), false);
  assert.equal(assignRows([{ id: 'x', box: { xmin: 0, ymin: 0, xmax: 10, ymax: 10 } }]).size, 0);
});
