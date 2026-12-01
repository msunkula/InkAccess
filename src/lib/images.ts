/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/** Browser-only image helpers (canvas based): compression, loading and cropping page images. */

import type { ManualSelection, NormPoint } from './types.ts';
import type { ImageDataLike } from './ink.ts';

export const compressImage = async (base64: string, maxWidth = 1600, quality = 0.75): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > maxWidth) {
        height = (maxWidth / width) * height;
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = base64;
  });
};

/** Loads an image (data URL) and draws it onto a new canvas at its natural size. */
export const loadImageToCanvas = async (src: string): Promise<HTMLCanvasElement> => {
  const mainCanvas = document.createElement('canvas');
  const mainCtx = mainCanvas.getContext('2d');
  const img = new Image();
  img.src = src;
  await new Promise(resolve => img.onload = resolve);
  mainCanvas.width = img.width;
  mainCanvas.height = img.height;
  mainCtx?.drawImage(img, 0, 0);
  return mainCanvas;
};

/** Pixel data of a whole canvas (for the ink map), or null without a 2D context. */
export const canvasImageData = (canvas: HTMLCanvasElement): ImageDataLike | null => {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

/** Smaller of a PNG and a JPEG (q=0.88) encoding; handwriting crops are often smaller as PNG. */
export const encodeSmallest = (canvas: HTMLCanvasElement, jpegQuality = 0.88): string => {
  const png = canvas.toDataURL('image/png');
  const jpeg = canvas.toDataURL('image/jpeg', jpegQuality);
  // Some browsers fall back to PNG for unsupported types; the prefix check keeps that honest
  return jpeg.startsWith('data:image/jpeg') && jpeg.length < png.length ? jpeg : png;
};

/**
 * Crops a region given in normalized 0-1000 page coordinates out of a canvas.
 * Returns a PNG data URL, or null when no 2D context is available.
 */
export const cropCanvasRegion = (mainCanvas: HTMLCanvasElement, bounds: ManualSelection['bounds']): string | null => {
  const { xmin, ymin, xmax, ymax } = bounds;

  const cropCanvas = document.createElement('canvas');
  const cropCtx = cropCanvas.getContext('2d');

  const sourceX = (xmin / 1000) * mainCanvas.width;
  const sourceY = (ymin / 1000) * mainCanvas.height;
  const sourceWidth = ((xmax - xmin) / 1000) * mainCanvas.width;
  const sourceHeight = ((ymax - ymin) / 1000) * mainCanvas.height;

  cropCanvas.width = sourceWidth;
  cropCanvas.height = sourceHeight;

  if (!cropCtx) {
    return null;
  }
  cropCtx.drawImage(
    mainCanvas,
    sourceX, sourceY, sourceWidth, sourceHeight,
    0, 0, sourceWidth, sourceHeight
  );

  return cropCanvas.toDataURL('image/png');
};

/**
 * Crop a selection for a figure. With a lasso polygon (`maskPoints`, normalized 0-1000)
 * the pixels outside the polygon become white; the output covers `bounds` (which may
 * have been snapped to the ink) so the polygon is clipped to that box as well.
 * Encodes as the smaller of PNG / JPEG. Returns null when no 2D context is available.
 */
export const cropSelection = (
  mainCanvas: HTMLCanvasElement,
  bounds: ManualSelection['bounds'],
  maskPoints?: NormPoint[]
): string | null => {
  const W = mainCanvas.width;
  const H = mainCanvas.height;
  const sx = Math.max(0, Math.floor((bounds.xmin / 1000) * W));
  const sy = Math.max(0, Math.floor((bounds.ymin / 1000) * H));
  const ex = Math.min(W, Math.ceil((bounds.xmax / 1000) * W));
  const ey = Math.min(H, Math.ceil((bounds.ymax / 1000) * H));
  const w = Math.max(1, ex - sx);
  const h = Math.max(1, ey - sy);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = w;
  cropCanvas.height = h;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) return null;

  // White background so clipped-away areas (and JPEG encoding) look like paper
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  if (maskPoints && maskPoints.length >= 3) {
    ctx.save();
    ctx.beginPath();
    maskPoints.forEach((p, i) => {
      const x = (p.x / 1000) * W - sx;
      const y = (p.y / 1000) * H - sy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(mainCanvas, sx, sy, w, h, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(mainCanvas, sx, sy, w, h, 0, 0, w, h);
  }

  return encodeSmallest(cropCanvas);
};
