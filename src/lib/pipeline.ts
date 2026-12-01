/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Per-page conversion pipeline: compress -> stream Markdown transcription -> repetition trim ->
 * reconcile figure markers + crop diagrams (snapped to the ink, lasso-clipped) -> describe each
 * figure with its page context -> deterministic Markdown -> HTML -> accessibility audit.
 * React-free: the UI passes callbacks (onStream, onPhase) and request options (signal, onWait)
 * and only manages state.
 *
 * The model writes Markdown + LaTeX + [[FIGURE n: ...]] / [[DESCRIBE: ...]] / [[illegible]] markers;
 * markdown.ts is the only place that emits tags, so no second "cleanup" model pass is needed.
 */

import { streamContentWithReader, isAbortError, type RequestOptions } from './gemini.ts';
import { isLooping, trimRepetition } from './repetition.ts';
import { DEFAULT_DIAGRAM_ALT } from './diagrams.ts';
import { buildPageHtml, cleanModelMarkdown, reconcileFigureMarkers } from './markdown.ts';
import { checkAccessibility } from './accessibility.ts';
import { compressImage, loadImageToCanvas, canvasImageData, cropSelection } from './images.ts';
import { buildTranscriptionPrompt, buildInlineDiagramsPrompt } from './prompts.ts';
import { buildInkMap, snapBox, type InkMap, type NormBox } from './ink.ts';
import { assignRows, defaultLayout, textLineBoxes } from './layout.ts';
import { describeFigure, mapWithConcurrency } from './describe.ts';
import { applyRedraw, redrawFigure } from './redraw.ts';
import { firstSentence, plainTitle, polishAlt } from './altText.ts';
import type { DiagramData, ManualSelection, PagePreview, PageResult, ConversionMode, SpeedPreset, ProcessingPhase } from './types.ts';

// Converted pages keyed by an image fingerprint + settings (only results without warnings are cached)
const resultCache = new Map<string, PageResult>();

/**
 * Fingerprint of the whole page image (length + two FNV-1a hashes). A fixed-length prefix is not
 * enough: same-sized pages with blank top margins share their first kilobyte of PNG/JPEG data.
 */
export const imageFingerprint = (data: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < data.length; i++) {
    const c = data.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 15);
  }
  return `${data.length.toString(36)}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
};

/** How many figure descriptions run at once. */
const DESCRIBE_CONCURRENCY = 2;
/** How many figure redraws run at once. */
const REDRAW_CONCURRENCY = 2;

export interface ConvertPageOptions {
  conversionMode: ConversionMode;
  speedPreset: SpeedPreset;
  /** Diagram selections for this page (inline-diagrams mode). */
  selections: ManualSelection[];
  /** Fit each diagram box to the ink it covers before cropping (default true). */
  snapToInk?: boolean;
  /** Also redraw each figure as a sanitized SVG (opt-in; default false). */
  redrawFigures?: boolean;
  /** Warnings known before conversion (e.g. failed diagram detection). */
  initialWarnings?: string[];
  /** Abort signal and backoff notifications for the model calls. */
  requestOptions: RequestOptions;
  /** Accumulated model Markdown while streaming, then the final page Markdown. */
  onStream: (text: string) => void;
  /** Phase changes while the page runs (kept for callers; the single-pass pipeline stays in 'converting'). */
  onPhase?: (phase: ProcessingPhase) => void;
}

/** Stable text for the selections (geometry + lasso), so editing a box invalidates the cache. */
const selectionsKey = (selections: ManualSelection[]): string =>
  selections
    .map(s => `${Math.round(s.bounds.xmin)},${Math.round(s.bounds.ymin)},${Math.round(s.bounds.xmax)},${Math.round(s.bounds.ymax)}${s.lasso ? 'L' : ''}`)
    .join(';');

/** Fallback alt + description when the describe pass fails: reuse the marker description. */
const fallbackFromMarker = (markerDescription: string, userAlt?: string): { alt: string; description?: string } => {
  const source = (markerDescription || userAlt || '').trim();
  const alt = polishAlt(plainTitle(firstSentence(source))) || DEFAULT_DIAGRAM_ALT;
  return source && source !== alt ? { alt, description: source } : { alt };
};

/** Converts one page. Throws on failure or abort; the caller isolates per-page errors. */
export const convertPage = async (preview: PagePreview, options: ConvertPageOptions): Promise<PageResult> => {
  const { conversionMode, speedPreset, selections, requestOptions, onStream } = options;
  const snapToInk = options.snapToInk !== false;
  const redrawFigures = options.redrawFigures === true;
        const i = preview.pageNumber;
        const pageWarnings: string[] = [...(options.initialWarnings || [])];

        // 4. Intelligent Caching check
        const cacheKey = `${imageFingerprint(preview.imageBase64)}_${conversionMode}_${selectionsKey(selections)}_${snapToInk ? 'snap' : 'raw'}_${speedPreset}${redrawFigures ? '_redraw' : ''}`;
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
          // One ink map per page: used to snap boxes and to find the text lines beside figures
          const pixels = canvasImageData(mainCanvas);
          const ink: InkMap | null = pixels ? buildInkMap(pixels) : null;
          const pageLines = ink ? textLineBoxes(ink) : [];

          const placed: Array<{ diagram: DiagramData; box: NormBox; selection: ManualSelection; markerDescription: string }> = [];
          for (const figure of reconciliation.figures) {
            const selection = selections[figure.selectionIndex];
            const bounds = snapToInk && ink ? snapBox(selection.bounds, ink) : selection.bounds;
            // A lasso keeps its polygon clip even when the bounds are snapped
            const maskPoints = selection.lasso && selection.points.length >= 3 ? selection.points : undefined;
            const croppedBase64 = cropSelection(mainCanvas, bounds, maskPoints);
            // An empty crop leaves the placeholder unmatched; preview/export then simply omit it
            if (croppedBase64 === null) continue;

            const layout = defaultLayout(bounds, pageLines);
            const needsReview = !!figure.needsReview || !!selection.autoDetected;
            placed.push({
              box: bounds,
              selection,
              markerDescription: figure.description || '',
              diagram: {
                // The marker index is the id, so Markdown `[[FIGURE n]]` and `diag-n` always agree
                id: `diag-${figure.selectionIndex}`,
                originalBase64: croppedBase64,
                editedBase64: croppedBase64,
                alt: figure.description || selection.alt || DEFAULT_DIAGRAM_ALT,
                width: layout.width,
                align: layout.align,
                wrap: layout.wrap,
                ...(maskPoints ? { maskPoints } : {}),
                ...(selection.autoDetected ? { autoDetected: true } : {}),
                ...(needsReview ? { needsReview: true } : {})
              }
            });
          }

          // Figures drawn side by side on the page are shown side by side
          const rows = assignRows(placed.map(p => ({ id: p.diagram.id, box: p.box })));
          for (const p of placed) {
            const rowId = rows.get(p.diagram.id);
            if (rowId) p.diagram.rowId = rowId;
          }

          // Context-aware describe pass (title, detailed description, plain-words alt)
          let failedDescriptions = 0;
          const pageMarkdown = markdown;
          await mapWithConcurrency(placed, DESCRIBE_CONCURRENCY, async (p) => {
            try {
              const described = await describeFigure({
                cropBase64: p.diagram.editedBase64,
                pageMarkdown,
                figureIndex: Number(p.diagram.id.slice('diag-'.length)),
                userAlt: p.selection.alt,
                signal: requestOptions.signal,
                onWait: requestOptions.onWait
              });
              if (described.title) p.diagram.title = described.title;
              if (described.description) p.diagram.description = described.description;
              p.diagram.alt = described.alt || fallbackFromMarker(p.markerDescription, p.selection.alt).alt;
            } catch (err) {
              if (isAbortError(err) || requestOptions.signal?.aborted) throw err;
              failedDescriptions += 1;
              const fallback = fallbackFromMarker(p.markerDescription, p.selection.alt);
              p.diagram.alt = fallback.alt;
              if (fallback.description) p.diagram.description = fallback.description;
              p.diagram.needsReview = true;
            }
          });
          if (failedDescriptions > 0) {
            const n = failedDescriptions;
            pageWarnings.push(`${n} figure description${n === 1 ? '' : 's'} could not be generated; the transcription's short description was used instead. Please review the alt text.`);
          }

          // Optional SVG redraw (confidence-gated; the cropped sketch is always kept)
          if (redrawFigures && placed.length > 0) {
            let failedRedraws = 0;
            await mapWithConcurrency(placed, REDRAW_CONCURRENCY, async (p) => {
              try {
                const result = await redrawFigure({
                  cropBase64: p.diagram.originalBase64,
                  width: Math.max(1, (p.box.xmax - p.box.xmin) * preview.width),
                  height: Math.max(1, (p.box.ymax - p.box.ymin) * preview.height),
                  title: p.diagram.title,
                  alt: p.diagram.alt,
                  description: p.diagram.description,
                  signal: requestOptions.signal,
                  onWait: requestOptions.onWait
                });
                Object.assign(p.diagram, applyRedraw(result));
              } catch (err) {
                if (isAbortError(err) || requestOptions.signal?.aborted) throw err;
                failedRedraws += 1;
                Object.assign(p.diagram, applyRedraw(null));
              }
            });
            if (failedRedraws > 0) {
              const n = failedRedraws;
              pageWarnings.push(`${n} figure${n === 1 ? '' : 's'} could not be redrawn as SVG; the original image${n === 1 ? ' is' : 's are'} shown.`);
            }
          }

          diagrams.push(...placed.map(p => p.diagram));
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
