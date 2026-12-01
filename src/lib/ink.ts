/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Ink maps: a coarse boolean grid of "dark" cells computed from page pixels, plus
 * `snapBox`, which fits a diagram box to the ink it covers (grows edges that cut through
 * strokes, trims blank margins, adds a little padding).
 *
 * Pure code on plain arrays (no canvas): callers pass `ImageData`-like objects, so it runs
 * in Node tests. Boxes use the app's normalized page coordinates (0-1000 on both axes).
 */

export interface ImageDataLike {
  data: ArrayLike<number>; // RGBA, row-major
  width: number;
  height: number;
}

export interface InkMap {
  /** Grid size in cells. */
  w: number;
  h: number;
  /** w * h cells, row-major; 1 = ink. */
  cells: Uint8Array;
  /** Source pixels per cell side. */
  scale: number;
}

export interface NormBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface InkMapOptions {
  /** A pixel is ink when its luminance is this far below the page background (0-255). */
  threshold?: number;
  /** Longest grid side in cells (controls the cell size). */
  maxCells?: number;
}

/** Default darkness threshold below the page background. */
export const DEFAULT_INK_THRESHOLD = 60;

/** Median of a 256-bin histogram. */
function histogramMedian(hist: Uint32Array, total: number): number {
  let acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc * 2 >= total) return v;
  }
  return 255;
}

/**
 * Build an ink map: the page background is the median luminance (robust to the amount
 * of writing), a pixel is ink when it is `threshold` darker than that, and a cell is ink
 * when at least ~2% of its pixels are (so JPEG speckle does not count).
 * Transparent pixels count as background.
 */
export function buildInkMap(img: ImageDataLike, options: InkMapOptions = {}): InkMap {
  const { threshold = DEFAULT_INK_THRESHOLD, maxCells = 400 } = options;
  const { data, width, height } = img;
  const scale = Math.max(1, Math.ceil(Math.max(width, height) / maxCells));
  const w = Math.max(1, Math.ceil(width / scale));
  const h = Math.max(1, Math.ceil(height / scale));
  const cells = new Uint8Array(w * h);
  if (width <= 0 || height <= 0) return { w, h, cells, scale };

  const lum = new Uint8Array(width * height);
  const hist = new Uint32Array(256);
  for (let p = 0, q = 0; p < width * height; p += 1, q += 4) {
    const a = data[q + 3] ?? 255;
    const l = a < 128 ? 255 : Math.round(0.299 * data[q] + 0.587 * data[q + 1] + 0.114 * data[q + 2]);
    lum[p] = l;
    hist[l] += 1;
  }
  const background = histogramMedian(hist, width * height);
  const cutoff = background - threshold;

  const counts = new Uint32Array(w * h);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const cy = Math.floor(y / scale) * w;
    for (let x = 0; x < width; x += 1) {
      if (lum[row + x] < cutoff) counts[cy + Math.floor(x / scale)] += 1;
    }
  }
  const minCount = Math.max(1, Math.round(scale * scale * 0.02));
  for (let i = 0; i < counts.length; i += 1) cells[i] = counts[i] >= minCount ? 1 : 0;
  return { w, h, cells, scale };
}

/** Ink map from text rows ('#' = ink, anything else = blank). Handy for tests and debugging. */
export function inkMapFromRows(rows: string[]): InkMap {
  const h = rows.length;
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const cells = new Uint8Array(w * h);
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x += 1) if (r[x] === '#') cells[y * w + x] = 1;
  });
  return { w, h, cells, scale: 1 };
}

export const isInk = (m: InkMap, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < m.w && y < m.h && m.cells[y * m.w + x] === 1;

/** Cell-space box, inclusive. */
export interface CellBox {
  c0: number;
  r0: number;
  c1: number;
  r1: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// Multiply before dividing so round numbers stay exact (300 * 20 / 1000 = 6, not 5.999...)
export function toCellBox(box: NormBox, m: InkMap): CellBox {
  return {
    c0: clamp(Math.floor((box.xmin * m.w) / 1000), 0, m.w - 1),
    r0: clamp(Math.floor((box.ymin * m.h) / 1000), 0, m.h - 1),
    c1: clamp(Math.ceil((box.xmax * m.w) / 1000) - 1, 0, m.w - 1),
    r1: clamp(Math.ceil((box.ymax * m.h) / 1000) - 1, 0, m.h - 1),
  };
}

export function toNormBox(b: CellBox, m: InkMap): NormBox {
  return {
    xmin: (b.c0 * 1000) / m.w,
    ymin: (b.r0 * 1000) / m.h,
    xmax: ((b.c1 + 1) * 1000) / m.w,
    ymax: ((b.r1 + 1) * 1000) / m.h,
  };
}

const rowHasInk = (m: InkMap, y: number, c0: number, c1: number): boolean => {
  for (let x = c0; x <= c1; x += 1) if (isInk(m, x, y)) return true;
  return false;
};

const colHasInk = (m: InkMap, x: number, r0: number, r1: number): boolean => {
  for (let y = r0; y <= r1; y += 1) if (isInk(m, x, y)) return true;
  return false;
};

/** Ink on row `y` (within c0..c1) that touches ink on the neighbouring row `y2` (8-connected). */
const rowContinues = (m: InkMap, y: number, y2: number, c0: number, c1: number): boolean => {
  for (let x = c0; x <= c1; x += 1) {
    if (isInk(m, x, y) && (isInk(m, x - 1, y2) || isInk(m, x, y2) || isInk(m, x + 1, y2))) return true;
  }
  return false;
};

const colContinues = (m: InkMap, x: number, x2: number, r0: number, r1: number): boolean => {
  for (let y = r0; y <= r1; y += 1) {
    if (isInk(m, x, y) && (isInk(m, x2, y - 1) || isInk(m, x2, y) || isInk(m, x2, y + 1))) return true;
  }
  return false;
};

export interface SnapOptions {
  /** Padding added on every side after snapping (normalized units; 15 = 1.5%). */
  pad?: number;
  /** How far each edge may grow to follow strokes (normalized units). */
  maxGrow?: number;
}

/**
 * Fit a box to the ink it covers:
 * 1. grow: while a stroke crosses an edge (ink on the edge line continues just outside it),
 *    move that edge outwards, up to `maxGrow` per side;
 * 2. trim: drop blank rows/columns at the edges;
 * 3. pad and clamp to the page.
 * A box with no ink at all is returned unchanged (clamped).
 */
export function snapBox(box: NormBox, m: InkMap, options: SnapOptions = {}): NormBox {
  const { pad = 15, maxGrow = 80 } = options;
  const clampBox = (b: NormBox): NormBox => ({
    xmin: Math.round(clamp(b.xmin, 0, 1000)),
    ymin: Math.round(clamp(b.ymin, 0, 1000)),
    xmax: Math.round(clamp(b.xmax, 0, 1000)),
    ymax: Math.round(clamp(b.ymax, 0, 1000)),
  });
  if (m.w === 0 || m.h === 0 || box.xmax <= box.xmin || box.ymax <= box.ymin) return clampBox(box);

  const b = toCellBox(box, m);
  const start = { ...b };
  const growX = Math.max(1, Math.round((maxGrow / 1000) * m.w));
  const growY = Math.max(1, Math.round((maxGrow / 1000) * m.h));

  // 1. Grow edges that cut through strokes
  let changed = true;
  while (changed) {
    changed = false;
    if (b.r0 > 0 && start.r0 - b.r0 < growY && rowContinues(m, b.r0, b.r0 - 1, b.c0, b.c1)) {
      b.r0 -= 1;
      changed = true;
    }
    if (b.r1 < m.h - 1 && b.r1 - start.r1 < growY && rowContinues(m, b.r1, b.r1 + 1, b.c0, b.c1)) {
      b.r1 += 1;
      changed = true;
    }
    if (b.c0 > 0 && start.c0 - b.c0 < growX && colContinues(m, b.c0, b.c0 - 1, b.r0, b.r1)) {
      b.c0 -= 1;
      changed = true;
    }
    if (b.c1 < m.w - 1 && b.c1 - start.c1 < growX && colContinues(m, b.c1, b.c1 + 1, b.r0, b.r1)) {
      b.c1 += 1;
      changed = true;
    }
  }

  // 2. Trim blank margins
  let hasInk = false;
  for (let y = b.r0; y <= b.r1 && !hasInk; y += 1) hasInk = rowHasInk(m, y, b.c0, b.c1);
  if (!hasInk) return clampBox(box);
  while (b.r0 < b.r1 && !rowHasInk(m, b.r0, b.c0, b.c1)) b.r0 += 1;
  while (b.r1 > b.r0 && !rowHasInk(m, b.r1, b.c0, b.c1)) b.r1 -= 1;
  while (b.c0 < b.c1 && !colHasInk(m, b.c0, b.r0, b.r1)) b.c0 += 1;
  while (b.c1 > b.c0 && !colHasInk(m, b.c1, b.r0, b.r1)) b.c1 -= 1;

  // 3. Pad and clamp
  const n = toNormBox(b, m);
  return clampBox({ xmin: n.xmin - pad, ymin: n.ymin - pad, xmax: n.xmax + pad, ymax: n.ymax + pad });
}
