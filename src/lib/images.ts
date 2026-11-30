/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/** Browser-only image helpers (canvas based): compression, loading and cropping page images. */

import type { ManualSelection } from './types.ts';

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
