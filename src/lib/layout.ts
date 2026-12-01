/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Page layout analysis on an ink map (see ink.ts) and default figure layout.
 *
 * findInkRegions
 *   Connected components of ink cells after a small dilation (wider horizontally than
 *   vertically, so letters of a word and words of a line merge while separate lines stay
 *   apart). Each region keeps the bounding box of its real (undilated) ink.
 *
 * classifyRegions
 *   Labels each region 'text' (a handwriting line), 'drawing' or 'noise':
 *   - noise: tiny specks (at most 2x2 cells of ink or fewer than 4 ink cells);
 *   - drawing: clearly taller than a text line (>= 2.5x the median line height) and not
 *     densely filled, OR moderately tall (>= 1.6x) with a long straight stroke (an axis,
 *     a box edge) spanning most of its width or height;
 *   - text: everything else.
 *   The median line height is taken over regions that look like lines (wider than tall);
 *   pages without such regions fall back to the median height of all regions.
 *
 * defaultLayout / assignRows
 *   Initial width / alignment / wrapping for a cropped figure, and grouping of figures
 *   that sit side by side on the page into rows.
 *
 * Pure code: runs in Node tests on synthetic grids.
 */

import { isInk, toNormBox, type InkMap, type NormBox, type CellBox } from './ink.ts';
import type { FigureAlign } from './types.ts';

export interface InkRegion {
  /** Cell-space bounding box of the region's ink (inclusive). */
  box: CellBox;
  /** Same box in normalized page coordinates. */
  norm: NormBox;
  /** Number of ink cells. */
  ink: number;
}

export type RegionKind = 'text' | 'drawing' | 'noise';

export interface ClassifiedRegion extends InkRegion {
  kind: RegionKind;
}

export interface RegionOptions {
  /** Horizontal dilation radius in cells (merges letters/words). */
  gapX?: number;
  /** Vertical dilation radius in cells (kept small so lines stay separate). */
  gapY?: number;
}

/** Connected ink regions (8-connected after dilation), in top-to-bottom, left-to-right order. */
export function findInkRegions(m: InkMap, options: RegionOptions = {}): InkRegion[] {
  const { gapX = 3, gapY = 1 } = options;
  const { w, h } = m;
  const total = w * h;

  // Dilate with a separable box filter (rows, then columns)
  const horiz = new Uint8Array(total);
  for (let y = 0; y < h; y += 1) {
    let last = -Infinity;
    for (let x = 0; x < w; x += 1) {
      if (m.cells[y * w + x]) last = x;
      if (x - last <= gapX) horiz[y * w + x] = 1;
    }
    last = Infinity;
    for (let x = w - 1; x >= 0; x -= 1) {
      if (m.cells[y * w + x]) last = x;
      if (last - x <= gapX) horiz[y * w + x] = 1;
    }
  }
  const dil = new Uint8Array(total);
  for (let x = 0; x < w; x += 1) {
    let last = -Infinity;
    for (let y = 0; y < h; y += 1) {
      if (horiz[y * w + x]) last = y;
      if (y - last <= gapY) dil[y * w + x] = 1;
    }
    last = Infinity;
    for (let y = h - 1; y >= 0; y -= 1) {
      if (horiz[y * w + x]) last = y;
      if (last - y <= gapY) dil[y * w + x] = 1;
    }
  }

  const label = new Int32Array(total).fill(-1);
  const regions: InkRegion[] = [];
  const stack: number[] = [];
  for (let start = 0; start < total; start += 1) {
    if (!dil[start] || label[start] !== -1) continue;
    const id = regions.length;
    let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity, ink = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      if (m.cells[p]) {
        ink += 1;
        if (x < c0) c0 = x;
        if (x > c1) c1 = x;
        if (y < r0) r0 = y;
        if (y > r1) r1 = y;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (dil[q] && label[q] === -1) {
            label[q] = id;
            stack.push(q);
          }
        }
      }
    }
    if (ink > 0) {
      const box = { c0, r0, c1, r1 };
      regions.push({ box, norm: toNormBox(box, m), ink });
    } else {
      regions.push({ box: { c0: 0, r0: 0, c1: -1, r1: -1 }, norm: { xmin: 0, ymin: 0, xmax: 0, ymax: 0 }, ink: 0 });
    }
  }
  return regions
    .filter((r) => r.ink > 0)
    .sort((a, b) => a.box.r0 - b.box.r0 || a.box.c0 - b.box.c0);
}

const boxW = (b: CellBox): number => b.c1 - b.c0 + 1;
const boxH = (b: CellBox): number => b.r1 - b.r0 + 1;

const median = (values: number[]): number => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Longest run of consecutive ink cells along any row or column inside the region. */
export function longestStroke(m: InkMap, b: CellBox): { horizontal: number; vertical: number } {
  let horizontal = 0;
  let vertical = 0;
  for (let y = b.r0; y <= b.r1; y += 1) {
    let run = 0;
    for (let x = b.c0; x <= b.c1; x += 1) {
      run = isInk(m, x, y) ? run + 1 : 0;
      if (run > horizontal) horizontal = run;
    }
  }
  for (let x = b.c0; x <= b.c1; x += 1) {
    let run = 0;
    for (let y = b.r0; y <= b.r1; y += 1) {
      run = isInk(m, x, y) ? run + 1 : 0;
      if (run > vertical) vertical = run;
    }
  }
  return { horizontal, vertical };
}

/** Median height (cells) of line-like regions: the typical handwriting line height. */
export function medianLineHeight(regions: InkRegion[]): number {
  const solid = regions.filter((r) => r.ink >= 4);
  const lineLike = solid.filter((r) => boxW(r.box) >= 2 * boxH(r.box));
  const pool = lineLike.length ? lineLike : solid;
  return Math.max(1, median(pool.map((r) => boxH(r.box))));
}

/** Label regions as text lines, drawings or noise (see the module comment for the rules). */
export function classifyRegions(m: InkMap, regions: InkRegion[]): ClassifiedRegion[] {
  const lineH = medianLineHeight(regions);
  return regions.map((r) => {
    const w = boxW(r.box);
    const h = boxH(r.box);
    if (r.ink < 4 || (w <= 2 && h <= 2)) return { ...r, kind: 'noise' as const };
    const density = r.ink / (w * h);
    const heightRatio = h / lineH;
    if (heightRatio >= 2.5 && density <= 0.45) return { ...r, kind: 'drawing' as const };
    if (heightRatio >= 1.6) {
      const s = longestStroke(m, r.box);
      const longH = s.horizontal >= Math.max(6, 0.6 * w);
      const longV = s.vertical >= Math.max(6, 0.6 * h);
      if (longH || longV) return { ...r, kind: 'drawing' as const };
    }
    return { ...r, kind: 'text' as const };
  });
}

/** Intersection over union of two normalized boxes. */
export function iou(a: NormBox, b: NormBox): number {
  const ix = Math.max(0, Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin));
  const iy = Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));
  const inter = ix * iy;
  const area = (x: NormBox) => Math.max(0, x.xmax - x.xmin) * Math.max(0, x.ymax - x.ymin);
  const union = area(a) + area(b) - inter;
  return union > 0 ? inter / union : 0;
}

/** Fraction of `inner` covered by `outer`. */
export function coverage(inner: NormBox, outer: NormBox): number {
  const ix = Math.max(0, Math.min(inner.xmax, outer.xmax) - Math.max(inner.xmin, outer.xmin));
  const iy = Math.max(0, Math.min(inner.ymax, outer.ymax) - Math.max(inner.ymin, outer.ymin));
  const a = Math.max(0, inner.xmax - inner.xmin) * Math.max(0, inner.ymax - inner.ymin);
  return a > 0 ? (ix * iy) / a : 0;
}

export interface ExtraDrawingOptions {
  /** Minimum width and height of an added drawing (normalized units). */
  minSize?: number;
  /** Padding added around each drawing box (normalized units). */
  pad?: number;
}

/**
 * Drawing regions the model missed: drawings at least `minSize` on both sides whose IoU with
 * every known box is below 0.1 and that are not mostly inside one of them.
 */
export function extraDrawingBoxes(m: InkMap, known: NormBox[], options: ExtraDrawingOptions = {}): NormBox[] {
  const { minSize = 60, pad = 10 } = options;
  const drawings = classifyRegions(m, findInkRegions(m)).filter((r) => r.kind === 'drawing');
  const out: NormBox[] = [];
  for (const d of drawings) {
    const b = d.norm;
    if (b.xmax - b.xmin < minSize || b.ymax - b.ymin < minSize) continue;
    if (known.some((k) => iou(b, k) >= 0.1 || coverage(b, k) >= 0.5)) continue;
    if (out.some((k) => iou(b, k) >= 0.1)) continue;
    out.push({
      xmin: Math.max(0, Math.round(b.xmin - pad)),
      ymin: Math.max(0, Math.round(b.ymin - pad)),
      xmax: Math.min(1000, Math.round(b.xmax + pad)),
      ymax: Math.min(1000, Math.round(b.ymax + pad)),
    });
  }
  return out;
}

/** Normalized boxes of the text lines on a page (input for defaultLayout). */
export function textLineBoxes(m: InkMap): NormBox[] {
  return classifyRegions(m, findInkRegions(m)).filter((r) => r.kind === 'text').map((r) => r.norm);
}

export interface FigureLayout {
  /** Width as a percentage of the text column (30-100, multiples of 10). */
  width: number;
  align: FigureAlign;
  wrap: boolean;
}

const verticalOverlap = (a: NormBox, b: NormBox): number =>
  Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));

/**
 * Default layout for a figure cropped from `box`:
 * - width: the box width as a share of the page, rounded to 10% and clamped to 30-100%;
 * - a narrow figure (< 45% of the page width) near the left or right margin with text lines
 *   beside it (on the other side, overlapping it vertically) floats to that side with wrap;
 * - anything else is centered without wrap.
 */
export function defaultLayout(box: NormBox, pageLines: NormBox[] = []): FigureLayout {
  const span = box.xmax - box.xmin;
  // Divide by 100 (not 1000 then x10) so e.g. 350 -> 3.5 rounds exactly
  const width = Math.min(100, Math.max(30, Math.round(span / 100) * 10));
  const narrow = span < 450;
  if (narrow) {
    const height = Math.max(1, box.ymax - box.ymin);
    const beside = (side: 'left' | 'right') =>
      pageLines.some((l) => {
        const overlap = verticalOverlap(l, box);
        if (overlap < Math.min(height, l.ymax - l.ymin) * 0.5) return false;
        return side === 'left' ? l.xmin >= box.xmax - 10 : l.xmax <= box.xmin + 10;
      });
    const center = (box.xmin + box.xmax) / 2;
    if (box.xmin <= 250 && center < 500 && beside('left')) return { width, align: 'left', wrap: true };
    if (box.xmax >= 750 && center > 500 && beside('right')) return { width, align: 'right', wrap: true };
  }
  return { width, align: 'center', wrap: false };
}

/**
 * Row ids for figures that sit side by side: consecutive figures (in reading order) whose
 * vertical spans overlap by more than 50% of the shorter one share a rowId. Figures that
 * are alone get no entry.
 */
export function assignRows(figures: Array<{ id: string; box: NormBox }>): Map<string, string> {
  const rows = new Map<string, string>();
  let group: Array<{ id: string; box: NormBox }> = [];
  const flush = () => {
    if (group.length > 1) {
      const rowId = `row-${group[0].id}`;
      for (const f of group) rows.set(f.id, rowId);
    }
    group = [];
  };
  for (const f of figures) {
    const prev = group[group.length - 1];
    if (prev) {
      const shorter = Math.max(1, Math.min(prev.box.ymax - prev.box.ymin, f.box.ymax - f.box.ymin));
      const sideBySide = verticalOverlap(prev.box, f.box) > 0.5 * shorter && iou(prev.box, f.box) < 0.5;
      if (!sideBySide) flush();
    }
    group.push(f);
  }
  flush();
  return rows;
}
