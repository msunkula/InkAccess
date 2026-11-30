/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Per-page conversion pipeline: compress -> stream transcription -> repetition trim ->
 * normalize -> crop/reconcile diagrams -> optional WCAG cleanup -> accessibility audit.
 * React-free: the UI passes callbacks (onStream, onPhase) and request options (signal, onWait)
 * and only manages state. This is the seam where a Markdown-first builder can be swapped in.
 */

import { generateContentWithRetry, isAbortError, streamContentWithReader, type RequestOptions } from './gemini.ts';
import { isLooping, trimRepetition } from './repetition.ts';
import { DEFAULT_DIAGRAM_ALT, reconcilePlaceholders } from './diagrams.ts';
import { normalizeHtmlStructure } from './htmlCleanup.ts';
import { checkAccessibility } from './accessibility.ts';
import { compressImage, loadImageToCanvas, cropCanvasRegion } from './images.ts';
import { buildTranscriptionPrompt, buildInlineDiagramsPrompt, buildWcagCleanupPrompt } from './prompts.ts';
import type { DiagramData, ManualSelection, PagePreview, PageResult, ConversionMode, SpeedPreset, ProcessingPhase } from './types.ts';

// Converted pages keyed by image prefix + settings (only results without warnings are cached)
const resultCache = new Map<string, PageResult>();

export const runWcagCleanup = async (html: string, pageNumber: number, requestOptions: RequestOptions = {}): Promise<string> => {
  const prompt = buildWcagCleanupPrompt(html, pageNumber);

  try {
    const response = await generateContentWithRetry({
      contents: [{ parts: [{ text: prompt }] }]
    }, requestOptions);
    const result = (response.text || '').replace(/```html|```/g, '').trim();
    return normalizeHtmlStructure(result);
  } catch (err) {
    // Cancellation must propagate so the run can stop; other cleanup failures fall back to the draft
    if (isAbortError(err)) throw err;
    console.error('Cleanup error:', err);
    return normalizeHtmlStructure(html);
  }
};

export interface ConvertPageOptions {
  conversionMode: ConversionMode;
  speedPreset: SpeedPreset;
  /** Diagram selections for this page (inline-diagrams mode). */
  selections: ManualSelection[];
  /** Warnings known before conversion (e.g. failed diagram detection). */
  initialWarnings?: string[];
  /** Abort signal and backoff notifications for the model calls. */
  requestOptions: RequestOptions;
  /** Accumulated model output while streaming, then the final HTML. */
  onStream: (text: string) => void;
  /** Phase changes while the page runs (the Quality-mode cleanup pass). */
  onPhase?: (phase: ProcessingPhase) => void;
}

/** Converts one page. Throws on failure or abort; the caller isolates per-page errors. */
export const convertPage = async (preview: PagePreview, options: ConvertPageOptions): Promise<PageResult> => {
  const { conversionMode, speedPreset, selections, requestOptions, onStream, onPhase } = options;
        const i = preview.pageNumber;
        const pageWarnings: string[] = [...(options.initialWarnings || [])];

        // 4. Intelligent Caching check
        const cacheKey = `${preview.imageBase64.substring(0, 1000)}_${conversionMode}_${selections.length}_${speedPreset}`;
        if (resultCache.has(cacheKey)) {
          const cached = resultCache.get(cacheKey)!;
          onStream(cached.htmlContent);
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

        let cleanedHtml = rawText.replace(/```html|```/g, '').trim();
        cleanedHtml = normalizeHtmlStructure(cleanedHtml);
        const diagrams: DiagramData[] = [];

        // If in inline-diagrams mode, process placeholders and crop images
        if (conversionMode === 'inline-diagrams') {
          const parser = new DOMParser();
          const doc = parser.parseFromString(cleanedHtml, 'text/html');
          const placeholders = Array.from(doc.querySelectorAll('diagram-placeholder'));


          const mainCanvas = await loadImageToCanvas(preview.imageBase64);

          // Crop one selection out of the page image and register it as a diagram
          const cropSelection = (
            placeholder: Element,
            selection: ManualSelection,
            alt: string,
            needsReview: boolean
          ) => {
            const id = `diag-${Math.random().toString(36).substr(2, 9)}`;

            const croppedBase64 = cropCanvasRegion(mainCanvas, selection.bounds);
            if (croppedBase64 === null) {
              placeholder.remove();
              return;
            }

            diagrams.push({
              id,
              originalBase64: croppedBase64,
              editedBase64: croppedBase64,
              alt,
              width: 100,
              ...(needsReview ? { needsReview: true } : {})
            });

            placeholder.setAttribute('id', id);
          };

          // Index of the top-level block (child of <body>) that holds each placeholder
          const topLevelBlocks = Array.from(doc.body.children);
          const blockIndexOf = (el: Element): number => {
            let node: Element | null = el;
            while (node && node.parentElement && node.parentElement !== doc.body) {
              node = node.parentElement;
            }
            const idx = node ? topLevelBlocks.indexOf(node) : -1;
            return idx >= 0 ? idx : topLevelBlocks.length;
          };

          const reconciliation = reconcilePlaceholders(
            placeholders.map(ph => ({ id: ph.getAttribute('id'), blockIndex: blockIndexOf(ph) })),
            selections,
            topLevelBlocks.length
          );

          // (a) Selections the model skipped: insert a placeholder near its vertical position.
          // Done first, while every block in the snapshot is still attached to the document.
          for (const insert of reconciliation.inserts) {
            const selection = selections[insert.selectionIndex];
            const el = doc.createElement('diagram-placeholder');
            doc.body.insertBefore(el, topLevelBlocks[insert.beforeBlock] ?? null);
            cropSelection(el, selection, selection.alt || DEFAULT_DIAGRAM_ALT, true);
          }
          if (reconciliation.inserts.length > 0) {
            const n = reconciliation.inserts.length;
            pageWarnings.push(`${n} diagram${n === 1 ? ' was' : 's were'} not placed by the model and ${n === 1 ? 'was' : 'were'} inserted automatically. Please check the position and description.`);
          }

          // (b) unknown ids and (c) duplicates are dropped; the rest are cropped in place
          placeholders.forEach((placeholder, idx) => {
            const decision = reconciliation.decisions[idx];
            if (decision.action === 'remove') {
              placeholder.remove();
              return;
            }
            const selection = selections[decision.selectionIndex];
            // Check both alt attribute and inner text for the description
            const altAttr = placeholder.getAttribute('alt');
            const innerText = placeholder.textContent?.trim();
            const alt = altAttr || innerText || selection.alt || DEFAULT_DIAGRAM_ALT;
            cropSelection(placeholder, selection, alt, false);
          });
          cleanedHtml = doc.body.innerHTML;
        }

        // 3. Concurrent WCAG Cleanup & Normalization
        // In Turbo mode, skip the redundant 2nd pass because the single-pass prompt enforces WCAG AA
        // and normalizeHtmlStructure repairs tag hierarchy instantaneously.
        if (speedPreset === 'quality') {
          const issues = checkAccessibility(cleanedHtml);
          if (issues.length > 0) {
            onPhase?.('cleaning');
            cleanedHtml = await runWcagCleanup(cleanedHtml, i, requestOptions);
            onPhase?.('converting');
          }
        }
        cleanedHtml = normalizeHtmlStructure(cleanedHtml);

        const accessibilityIssues = checkAccessibility(cleanedHtml);

        const result: PageResult = {
          pageNumber: i,
          imageBase64: preview.imageBase64,
          htmlContent: cleanedHtml,
          accessibilityIssues,
          diagrams,
          status: 'ok',
          ...(pageWarnings.length > 0 ? { warnings: pageWarnings } : {})
        };

        // 4. Update Cache & Streaming Text (results with warnings are not cached so a re-run can do better)
        if (pageWarnings.length === 0) {
          resultCache.set(cacheKey, result);
        }

        onStream(cleanedHtml);
        return result;
};
