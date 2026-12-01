/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Whole-page diagram auto-detection: one model call plus pure post-processing
 * (micro-crop / thin-line filtering and proximity merging) that is unit tested,
 * cross-checked with drawing regions found in the page ink (ink.ts / layout.ts).
 */

import { generateContentWithRetry, isAbortError, type RequestOptions } from './gemini.ts';
import { formatErrorMessage, safeJsonParse } from './htmlCleanup.ts';
import { buildDetectionPrompt } from './prompts.ts';
import { compressImage, loadImageToCanvas, canvasImageData } from './images.ts';
import { buildInkMap, type InkMap, type NormBox } from './ink.ts';
import { extraDrawingBoxes } from './layout.ts';
import type { DetectionEngine, ManualSelection } from './types.ts';

/** Keeps plausible diagram boxes ([ymin, xmin, ymax, xmax], 0-1000) from raw model detections. */
export const filterDetectionBoxes = (data: any[]): number[][] => {
    // Filter out micro-crops and thin line annotations (e.g. underlines, margin brackets, pointer arrows)
    const MIN_DIMENSION = 40; // ~4.0% of page width/height
    const MIN_AREA = 2500; // ~0.25% total page area

    const validBoxes = data.filter((item: any) => {
      if (!item.box_2d || !Array.isArray(item.box_2d) || item.box_2d.length < 4) return false;
      const [ymin, xmin, ymax, xmax] = item.box_2d;
      const height = Math.abs(ymax - ymin);
      const width = Math.abs(xmax - xmin);
      const area = height * width;

      // Must meet minimum height/width and area
      if (height < MIN_DIMENSION && width < MIN_DIMENSION) return false;
      if (area < MIN_AREA) return false;

      // Filter out thin lines (e.g. underlines, strikethroughs, or margin bracket bars)
      if (height < 25 || width < 25) return false;

      // Filter out extreme aspect ratios typical of sentence underlines or margin lines
      const aspectRatio = width / Math.max(1, height);
      if (aspectRatio > 8 || aspectRatio < 0.12) return false;

      return true;
    }).map((item: any) => item.box_2d as number[]);
    return validBoxes;
};

/** Merges overlapping or near-adjacent boxes, in input order. */
export const mergeDetectionBoxes = (validBoxes: number[][]): number[][] => {
    // Merge overlapping or near-adjacent boxes to keep multi-part flowcharts/diagrams intact
    const mergedBoxes: number[][] = [];
    for (const box of validBoxes) {
      let [ymin1, xmin1, ymax1, xmax1] = box;
      let merged = false;
      for (let i = 0; i < mergedBoxes.length; i++) {
        const [ymin2, xmin2, ymax2, xmax2] = mergedBoxes[i];
        const PADDING = 25; // 2.5% padding distance for proximity merge
        const xOverlap = Math.max(0, Math.min(xmax1, xmax2) - Math.max(xmin1, xmin2) + PADDING);
        const yOverlap = Math.max(0, Math.min(ymax1, ymax2) - Math.max(ymin1, ymin2) + PADDING);

        if (xOverlap > 0 && yOverlap > 0) {
          mergedBoxes[i] = [
            Math.min(ymin1, ymin2),
            Math.min(xmin1, xmin2),
            Math.max(ymax1, ymax2),
            Math.max(xmax1, xmax2)
          ];
          merged = true;
          break;
        }
      }
      if (!merged) {
        mergedBoxes.push([ymin1, xmin1, ymax1, xmax1]);
      }
    }
    return mergedBoxes;
};

const randomId = (): string => Math.random().toString(36).substr(2, 9);

/** Turns merged boxes into selections with fresh random ids. */
export const boxesToSelections = (mergedBoxes: number[][]): ManualSelection[] => {
    return mergedBoxes.map((box: number[]) => ({
      id: randomId(),
      bounds: {
        ymin: box[0],
        xmin: box[1],
        ymax: box[2],
        xmax: box[3]
      },
      points: []
    }));
};

/** Selections for drawing regions found in the ink (flagged `autoDetected`, so they get reviewed). */
export const inkBoxesToSelections = (boxes: NormBox[]): ManualSelection[] =>
  boxes.map(b => ({
    id: randomId(),
    bounds: { xmin: b.xmin, ymin: b.ymin, xmax: b.xmax, ymax: b.ymax },
    points: [],
    autoDetected: true,
  }));

/**
 * Model selections plus the ink drawings the model missed (IoU < 0.1 with every model box),
 * sorted top to bottom so `[[FIGURE n]]` numbering follows the page.
 */
export const mergeInkDetections = (modelSelections: ManualSelection[], ink: InkMap): ManualSelection[] => {
  const extra = inkBoxesToSelections(extraDrawingBoxes(ink, modelSelections.map(s => s.bounds)));
  return [...modelSelections, ...extra].sort((a, b) => a.bounds.ymin - b.bounds.ymin || a.bounds.xmin - b.bounds.xmin);
};

/** Only the ink detector (no API call). */
export const inkOnlySelections = (ink: InkMap): ManualSelection[] => mergeInkDetections([], ink);

export const autoDetectDiagrams = async (imageBase64: string, requestOptions: RequestOptions = {}): Promise<ManualSelection[]> => {
  const prompt = buildDetectionPrompt();

  try {
    const response = await generateContentWithRetry({
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "image/jpeg", data: imageBase64 } }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json"
      }
    }, requestOptions);
    let data = safeJsonParse<any[]>(response.text, []);
    if (!Array.isArray(data)) data = [];

    return boxesToSelections(mergeDetectionBoxes(filterDetectionBoxes(data)));
  } catch (err) {
    console.error('Auto-detect error:', err);
    throw err;
  }
};

/** Ink map of a page image (data URL), or null when the image cannot be read. Browser only. */
export const pageInkMap = async (imageDataUrl: string): Promise<InkMap | null> => {
  try {
    const canvas = await loadImageToCanvas(imageDataUrl);
    const pixels = canvasImageData(canvas);
    return pixels ? buildInkMap(pixels) : null;
  } catch (err) {
    console.warn('Could not analyse the page ink:', err);
    return null;
  }
};

export interface PageDetection {
  selections: ManualSelection[];
  /** Non-fatal problem worth showing (e.g. the model failed and only ink drawings were used). */
  warning?: string;
}

/**
 * Detect diagrams on one page image (data URL). Browser only.
 * - 'gemini-ink': model boxes plus ink drawings the model missed; if the model call fails
 *   (not by abort) the ink drawings are used alone, with a warning.
 * - 'ink-only': ink drawings only, no API call.
 * Throws when nothing could be detected at all (model failed and the ink is unreadable) or on abort.
 */
export const detectPageDiagrams = async (
  imageDataUrl: string,
  engine: DetectionEngine,
  requestOptions: RequestOptions = {}
): Promise<PageDetection> => {
  if (engine === 'ink-only') {
    const ink = await pageInkMap(imageDataUrl);
    if (!ink) throw new Error('Could not read this page image for ink-based detection.');
    return { selections: inkOnlySelections(ink) };
  }

  let modelSelections: ManualSelection[] | null = null;
  let modelError: unknown = null;
  try {
    // Compress image for detection to optimize speed and precision
    const compressed = await compressImage(imageDataUrl, 1600, 0.75);
    modelSelections = await autoDetectDiagrams(compressed.split(',')[1], requestOptions);
  } catch (err) {
    if (isAbortError(err) || requestOptions.signal?.aborted) throw err;
    modelError = err;
  }

  const ink = await pageInkMap(imageDataUrl);
  if (modelSelections) {
    return { selections: ink ? mergeInkDetections(modelSelections, ink) : modelSelections };
  }
  if (!ink) throw modelError;
  return {
    selections: inkOnlySelections(ink),
    warning: `${formatErrorMessage(modelError, 'Diagram detection failed for this page.')} Drawings were located from the ink only; please check them.`,
  };
};
