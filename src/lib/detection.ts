/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Whole-page diagram auto-detection: one model call plus pure post-processing
 * (micro-crop / thin-line filtering and proximity merging) that is unit tested.
 */

import { generateContentWithRetry, type RequestOptions } from './gemini.ts';
import { safeJsonParse } from './htmlCleanup.ts';
import { buildDetectionPrompt } from './prompts.ts';
import type { ManualSelection } from './types.ts';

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

/** Turns merged boxes into selections with fresh random ids. */
export const boxesToSelections = (mergedBoxes: number[][]): ManualSelection[] => {
    return mergedBoxes.map((box: number[]) => ({
      id: Math.random().toString(36).substr(2, 9),
      bounds: {
        ymin: box[0],
        xmin: box[1],
        ymax: box[2],
        xmax: box[3]
      },
      points: []
    }));
};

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
