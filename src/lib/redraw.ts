/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Optional "Redraw" pass: ask Gemini for a clean SVG reconstruction of a cropped figure,
 * with a self-reported confidence. The SVG is always sanitized (svg.ts) and the original
 * sketch is always kept; below the confidence threshold the image stays the default view
 * and the figure is listed in the review queue.
 */

import { generateContentWithRetry, type RequestOptions } from './gemini.ts';
import { repairJsonBackslashes, splitDataUrl } from './describe.ts';
import { buildFigureRedrawPrompt } from './prompts.ts';
import { sanitizeSvg, viewBoxFor } from './svg.ts';
import { plainTitle } from './altText.ts';
import { effectiveView } from './diagrams.ts';
import type { DiagramData } from './types.ts';

/** Redraws with a lower confidence keep the image as the default view and need review. */
export const REDRAW_CONFIDENCE_THRESHOLD = 0.7;

/** Gemini response schema for the redraw pass. */
export const REDRAW_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    svg: { type: 'STRING' },
    confidence: { type: 'NUMBER' },
    notes: { type: 'STRING' },
  },
  required: ['svg', 'confidence'],
};

export interface RedrawResult {
  /** Sanitized SVG markup. */
  svg: string;
  /** 0..1 */
  confidence: number;
  notes?: string;
}

/** Confidence as a 0..1 number (accepts 0..1, percentages and numeric strings; else 0). */
export function normalizeConfidence(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : NaN;
  if (!Number.isFinite(n) || n < 0) return 0;
  const v = n > 1 && n <= 100 ? n / 100 : n;
  return Math.min(1, v);
}

function tryParse(s: string): Record<string, unknown> | null {
  for (const candidate of [s, repairJsonBackslashes(s)]) {
    try {
      const v: unknown = JSON.parse(candidate);
      if (Array.isArray(v) && v[0] && typeof v[0] === 'object') return v[0] as Record<string, unknown>;
      if (v && typeof v === 'object') return v as Record<string, unknown>;
    } catch {
      // next candidate
    }
  }
  return null;
}

/**
 * Read `{svg, confidence, notes}` from a model answer: JSON (fenced or with stray text),
 * or as a last resort a bare `<svg>…</svg>` in the text (confidence then 0 unless stated).
 * The SVG is sanitized; returns null when no usable SVG remains.
 */
export function parseRedrawResponse(raw: string): RedrawResult | null {
  let text = (raw || '').trim();
  if (!text) return null;
  const fence = /^```[\w-]*\s*\n([\s\S]*?)\n?```$/.exec(text);
  if (fence) text = fence[1].trim();

  let obj = tryParse(text);
  if (!obj) {
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) obj = tryParse(text.slice(first, last + 1));
  }

  let svgSource = '';
  let confidence: unknown;
  let notes = '';
  if (obj) {
    svgSource = typeof obj.svg === 'string' ? obj.svg : '';
    confidence = obj.confidence;
    notes = typeof obj.notes === 'string' ? obj.notes.replace(/\s+/g, ' ').trim() : '';
  }
  if (!svgSource) {
    const m = /<svg\b[\s\S]*?<\/svg>/i.exec(text);
    if (m) svgSource = m[0].replace(/\\"/g, '"').replace(/\\n/g, '\n');
    const c = /"?confidence"?\s*[:=]\s*"?([\d.]+)/i.exec(text);
    if (c) confidence = c[1];
  }
  const svg = sanitizeSvg(svgSource);
  if (!svg) return null;
  const result: RedrawResult = { svg, confidence: normalizeConfidence(confidence) };
  if (notes) result.notes = notes.slice(0, 500);
  return result;
}

export interface RedrawFigureParams {
  /** The cropped figure (data URL). */
  cropBase64: string;
  /** Crop size in pixels (only the aspect ratio matters). */
  width: number;
  height: number;
  title?: string;
  alt?: string;
  description?: string;
  signal?: AbortSignal;
  onWait?: RequestOptions['onWait'];
  /** Extra request options (tests inject fetchImpl). */
  requestOptions?: RequestOptions;
}

/** The request body sent for one redraw (exported for tests). */
export function buildRedrawRequest(params: Pick<RedrawFigureParams, 'cropBase64' | 'width' | 'height' | 'title' | 'alt' | 'description'>): Record<string, unknown> {
  const { viewBox } = viewBoxFor(params.width, params.height);
  const { mimeType, data } = splitDataUrl(params.cropBase64);
  return {
    contents: [
      {
        parts: [
          {
            text: buildFigureRedrawPrompt(viewBox, {
              title: params.title ? plainTitle(params.title) : '',
              alt: params.alt || '',
              description: params.description ? plainTitle(params.description) : '',
            }),
          },
          { inlineData: { mimeType, data } },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: REDRAW_RESPONSE_SCHEMA,
    },
  };
}

/** Redraw one figure as SVG. Throws on request failure, abort, or an unusable answer. */
export async function redrawFigure(params: RedrawFigureParams): Promise<RedrawResult> {
  const { text } = await generateContentWithRetry(buildRedrawRequest(params), {
    ...(params.requestOptions || {}),
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.onWait ? { onWait: params.onWait } : {}),
  });
  const parsed = parseRedrawResponse(text);
  if (!parsed) throw new Error('The model did not return a usable SVG drawing.');
  return parsed;
}

/**
 * Diagram fields for a redraw outcome (confidence gating):
 * - null (failed): status 'failed', the image stays; any earlier redraw is kept,
 * - below the threshold: SVG stored, status 'low-confidence', view stays 'image',
 * - otherwise: status 'ok', view 'redrawn'.
 */
export function applyRedraw(result: RedrawResult | null, threshold: number = REDRAW_CONFIDENCE_THRESHOLD): Partial<DiagramData> {
  if (!result || !result.svg) return { redrawStatus: 'failed' };
  const confidence = normalizeConfidence(result.confidence);
  if (confidence < threshold) {
    return { redrawSvg: result.svg, redrawConfidence: confidence, redrawStatus: 'low-confidence', redrawView: 'image' };
  }
  return { redrawSvg: result.svg, redrawConfidence: confidence, redrawStatus: 'ok', redrawView: 'redrawn' };
}

/** What a figure shows (lives in diagrams.ts so the renderer needs no network code). */
export { effectiveView };
