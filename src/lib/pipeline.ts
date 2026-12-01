/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Per-page conversion pipeline: compress -> stream Markdown transcription -> repetition trim ->
 * reconcile figure markers + crop diagrams -> deterministic Markdown -> HTML -> accessibility audit.
 * React-free: the UI passes callbacks (onStream, onPhase) and request options (signal, onWait)
 * and only manages state.
 *
 * The model writes Markdown + LaTeX + [[FIGURE n: ...]] / [[DESCRIBE: ...]] / [[illegible]] markers;
 * markdown.ts is the only place that emits tags, so no second "cleanup" model pass is needed.
 */

import { streamContentWithReader, type RequestOptions } from './gemini.ts';
import { isLooping, trimRepetition } from './repetition.ts';
import { DEFAULT_DIAGRAM_ALT } from './diagrams.ts';
import { buildPageHtml, cleanModelMarkdown, reconcileFigureMarkers } from './markdown.ts';
import { checkAccessibility } from './accessibility.ts';
import { compressImage, loadImageToCanvas, cropCanvasRegion } from './images.ts';
import { buildTranscriptionPrompt, buildInlineDiagramsPrompt } from './prompts.ts';
import type { DiagramData, ManualSelection, PagePreview, PageResult, ConversionMode, SpeedPreset, ProcessingPhase } from './types.ts';

// Converted pages keyed by image prefix + settings (only results without warnings are cached)
const resultCache = new Map<string, PageResult>();

export interface ConvertPageOptions {
  conversionMode: ConversionMode;
  speedPreset: SpeedPreset;
  /** Diagram selections for this page (inline-diagrams mode). */
  selections: ManualSelection[];
  /** Warnings known before conversion (e.g. failed diagram detection). */
  initialWarnings?: string[];
  /** Abort signal and backoff notifications for the model calls. */
  requestOptions: RequestOptions;
  /** Accumulated model Markdown while streaming, then the final page Markdown. */
  onStream: (text: string) => void;
  /** Phase changes while the page runs (kept for callers; the single-pass pipeline stays in 'converting'). */
  onPhase?: (phase: ProcessingPhase) => void;
}

/** Converts one page. Throws on failure or abort; the caller isolates per-page errors. */
export const convertPage = async (preview: PagePreview, options: ConvertPageOptions): Promise<PageResult> => {
  const { conversionMode, speedPreset, selections, requestOptions, onStream } = options;
        const i = preview.pageNumber;
        const pageWarnings: string[] = [...(options.initialWarnings || [])];

        // 4. Intelligent Caching check
        const cacheKey = `${preview.imageBase64.substring(0, 1000)}_${conversionMode}_${selections.length}_${speedPreset}`;
        if (resultCache.has(cacheKey)) {
          const cached = resultCache.get(cacheKey)!;
          onStream(cached.markdown ?? '');
          return { ...cached, status: 'ok' };
        }

        // 1. Client-Side Image Compression (1200px in Turbo for max speed, 1600px in Quality)
        const maxWidth = speedPreset === 'turbo' ? 1200 : 1600;
        const quality = speedPreset === 'turbo' ? 0.80 : 0.85;
        const compressedBase64Full = await compressImage(
          preview.imageBase64,
          maxWidth,
          quality
        );
        const imageBase64 = compressedBase64Full.split(',')[1];

        const prompt = (conversionMode === 'transcription' || conversionMode === 'side-by-side')
          ? buildTranscriptionPrompt()
          : buildInlineDiagramsPrompt(selections);

        const response = await streamContentWithReader({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType: "image/jpeg", data: imageBase64 } }
              ]
            }
          ]
        }, (accumulated) => {
          onStream(accumulated);
        }, { ...requestOptions, stopWhen: isLooping, stopCheckEveryChars: 1000 });

        let rawText = response.text || '';
        // Repetition loop: the stream was cut early (or ended looping); keep the useful prefix.
        if (response.stoppedEarly || isLooping(rawText)) {
          rawText = trimRepetition(rawText);
          pageWarnings.push('The model started repeating itself; the repeated output was trimmed. Please check the end of this page.');
        }

        let markdown = cleanModelMarkdown(rawText);
        const diagrams: DiagramData[] = [];

        // If in inline-diagrams mode, reconcile the figure markers with the selections and crop images
        if (conversionMode === 'inline-diagrams' && selections.length > 0) {
          // Missing selections are inserted by position, unknown indices dropped, duplicates keep the first
          const reconciliation = reconcileFigureMarkers(markdown, selections);
          markdown = reconciliation.markdown;

          if (reconciliation.inserted > 0) {
            const n = reconciliation.inserted;
            pageWarnings.push(`${n} diagram${n === 1 ? ' was' : 's were'} not placed by the model and ${n === 1 ? 'was' : 'were'} inserted automatically. Please check the position and description.`);
          }

          const mainCanvas = await loadImageToCanvas(preview.imageBase64);

          for (const figure of reconciliation.figures) {
            const selection = selections[figure.selectionIndex];
            const croppedBase64 = cropCanvasRegion(mainCanvas, selection.bounds);
            // An empty crop leaves the placeholder unmatched; preview/export then simply omit it
            if (croppedBase64 === null) continue;

            diagrams.push({
              // The marker index is the id, so Markdown `[[FIGURE n]]` and `diag-n` always agree
              id: `diag-${figure.selectionIndex}`,
              originalBase64: croppedBase64,
              editedBase64: croppedBase64,
              alt: figure.description || selection.alt || DEFAULT_DIAGRAM_ALT,
              width: 100,
              ...(figure.needsReview ? { needsReview: true } : {})
            });
          }
        }

        const htmlContent = buildPageHtml(markdown, conversionMode);
        const accessibilityIssues = checkAccessibility(htmlContent);

        const result: PageResult = {
          pageNumber: i,
          imageBase64: preview.imageBase64,
          markdown,
          htmlContent,
          accessibilityIssues,
          diagrams,
          status: 'ok',
          ...(pageWarnings.length > 0 ? { warnings: pageWarnings } : {})
        };

        // 4. Update Cache & Streaming Text (results with warnings are not cached so a re-run can do better)
        if (pageWarnings.length === 0) {
          resultCache.set(cacheKey, result);
        }

        onStream(markdown);
        return result;
};
