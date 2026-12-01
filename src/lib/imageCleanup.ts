/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure pixel helpers for photographed / scanned pages (no canvas, no AI):
 * rotation bookkeeping and illumination cleanup. Cleanup estimates the paper
 * brightness in a coarse grid (a bright percentile per block), divides it out so
 * shadows and uneven lighting become flat white, then stretches the contrast.
 */

export interface PixelImage {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

export interface CleanPixelImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Rotation normalized to 0, 90, 180 or 270 degrees (clockwise). */
export const normalizeRotation = (deg: number): 0 | 90 | 180 | 270 => {
  const r = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return r as 0 | 90 | 180 | 270;
};

/** Canvas size after rotating by `deg` (width and height swap for 90 / 270). */
export const rotatedSize = (width: number, height: number, deg: number): { width: number; height: number } => {
  const r = normalizeRotation(deg);
  return r === 90 || r === 270 ? { width: height, height: width } : { width, height };
};

/** Rotates RGBA pixel data clockwise by a multiple of 90 degrees. */
export const rotatePixels = (img: PixelImage, deg: number): CleanPixelImage => {
  const r = normalizeRotation(deg);
  const { width: w, height: h } = img;
  const size = rotatedSize(w, h, r);
  const out = new Uint8ClampedArray(size.width * size.height * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx: number;
      let ny: number;
      if (r === 90) { nx = h - 1 - y; ny = x; }
      else if (r === 180) { nx = w - 1 - x; ny = h - 1 - y; }
      else if (r === 270) { nx = y; ny = w - 1 - x; }
      else { nx = x; ny = y; }
      const si = (y * w + x) * 4;
      const di = (ny * size.width + nx) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = img.data[si + 3];
    }
  }
  return { data: out, width: size.width, height: size.height };
};

const luminance = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Value at percentile `p` (0-1) of a 256-bin histogram holding `total` samples. */
const histPercentile = (hist: Uint32Array, total: number, p: number): number => {
  const target = Math.max(1, Math.ceil(total * p));
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) return v;
  }
  return 255;
};

export interface CleanupOptions {
  /** Block size in pixels for the background estimate; default ~1/24 of the short side (min 16). */
  blockSize?: number;
  /** Percentile treated as "paper" inside each block (default 0.9). */
  backgroundPercentile?: number;
  /** Fraction of darkest / brightest pixels clipped by the contrast stretch (default 0.005 / 0.02). */
  lowClip?: number;
  highClip?: number;
}

/**
 * Background flattening plus contrast stretch. Returns new pixel data; alpha is
 * preserved. Colours keep their hue (all channels are scaled by the same factor).
 */
export const cleanupIllumination = (img: PixelImage, options: CleanupOptions = {}): CleanPixelImage => {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  if (w === 0 || h === 0) return { data: out, width: w, height: h };

  const block = Math.max(4, Math.round(options.blockSize ?? Math.max(16, Math.min(w, h) / 24)));
  const pct = options.backgroundPercentile ?? 0.9;
  const gw = Math.ceil(w / block);
  const gh = Math.ceil(h / block);

  // 1. Bright-percentile background per block
  const grid = new Float32Array(gw * gh);
  const hist = new Uint32Array(256);
  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      hist.fill(0);
      let total = 0;
      const y1 = Math.min(h, (by + 1) * block);
      const x1 = Math.min(w, (bx + 1) * block);
      for (let y = by * block; y < y1; y++) {
        for (let x = bx * block; x < x1; x++) {
          const i = (y * w + x) * 4;
          hist[Math.round(luminance(data[i], data[i + 1], data[i + 2]))]++;
          total++;
        }
      }
      grid[by * gw + bx] = Math.max(1, histPercentile(hist, total, pct));
    }
  }

  // 2. Divide by the bilinearly interpolated background
  const lumHist = new Uint32Array(256);
  const lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / block - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / block - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const fx = gx - x0;
      const bg =
        grid[y0 * gw + x0] * (1 - fx) * (1 - fy) +
        grid[y0 * gw + x1] * fx * (1 - fy) +
        grid[y1 * gw + x0] * (1 - fx) * fy +
        grid[y1 * gw + x1] * fx * fy;
      const factor = 255 / Math.max(1, bg);
      const i = (y * w + x) * 4;
      const r = Math.min(255, data[i] * factor);
      const g = Math.min(255, data[i + 1] * factor);
      const b = Math.min(255, data[i + 2] * factor);
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = data[i + 3];
      const l = luminance(r, g, b);
      lum[y * w + x] = l;
      lumHist[Math.round(l)]++;
    }
  }

  // 3. Contrast stretch on luminance (scale channels together to keep colour)
  const total = w * h;
  const lo = histPercentile(lumHist, total, options.lowClip ?? 0.005);
  const hi = histPercentile(lumHist, total, 1 - (options.highClip ?? 0.02));
  if (hi - lo >= 8) {
    const scale = 255 / (hi - lo);
    for (let p = 0; p < total; p++) {
      const l = lum[p];
      const target = Math.min(255, Math.max(0, (l - lo) * scale));
      const i = p * 4;
      if (l <= 0) {
        out[i] = out[i + 1] = out[i + 2] = 0;
        continue;
      }
      const k = target / l;
      out[i] = Math.min(255, out[i] * k);
      out[i + 1] = Math.min(255, out[i + 1] * k);
      out[i + 2] = Math.min(255, out[i + 2] * k);
    }
  }
  return { data: out, width: w, height: h };
};
