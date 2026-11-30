/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure helpers for inline diagram placeholders:
 * - reconciling the `<diagram-placeholder id="diag-N">` tags the model emitted
 *   with the diagram selections we asked for (missing, unknown, duplicate ids),
 * - rendering a diagram figure as escaped HTML,
 * - replacing placeholders in an HTML string with rendered figures.
 */

import { clampNumber, escapeAttr, escapeHtml } from './html.ts';

export interface SelectionLike {
  bounds: { ymin: number };
  alt?: string;
}

export interface PlaceholderRef {
  /** The id attribute as emitted by the model, e.g. "diag-0". */
  id: string | null | undefined;
  /** Index of the top-level block (child of <body>) that contains the placeholder. */
  blockIndex: number;
}

export type PlaceholderDecision =
  | { action: 'keep'; selectionIndex: number }
  | { action: 'remove'; reason: 'unknown-id' | 'duplicate' };

export interface DiagramInsertion {
  selectionIndex: number;
  /** Insert before this top-level block; equal to blockCount means "append". */
  beforeBlock: number;
}

export interface ReconcileResult {
  /** One decision per input placeholder, in the same order. */
  decisions: PlaceholderDecision[];
  /** Selections the model never placed, in document order. */
  inserts: DiagramInsertion[];
}

/** Parse "diag-3" (case-insensitive, surrounding whitespace allowed) into 3; anything else is -1. */
export function parseDiagramIndex(id: string | null | undefined): number {
  if (typeof id !== 'string') return -1;
  const m = /^diag-(\d+)$/i.exec(id.trim());
  return m ? Number(m[1]) : -1;
}

/**
 * Decide what to do with each emitted placeholder and where to insert the
 * selections the model skipped.
 *
 * Missing selections are positioned by their `ymin` relative to the kept
 * placeholders ("anchors"): a missing diagram goes right after the last anchor
 * that sits above it on the page, or before the first anchor if it is above all
 * of them. With no anchors at all it is appended at the end.
 */
export function reconcilePlaceholders(
  placeholders: PlaceholderRef[],
  selections: SelectionLike[],
  blockCount: number,
): ReconcileResult {
  const seen = new Set<number>();
  const decisions: PlaceholderDecision[] = [];
  const anchors: Array<{ ymin: number; blockIndex: number }> = [];

  for (const ph of placeholders) {
    const index = parseDiagramIndex(ph.id);
    if (index < 0 || index >= selections.length) {
      decisions.push({ action: 'remove', reason: 'unknown-id' });
    } else if (seen.has(index)) {
      decisions.push({ action: 'remove', reason: 'duplicate' });
    } else {
      seen.add(index);
      decisions.push({ action: 'keep', selectionIndex: index });
      anchors.push({ ymin: selections[index].bounds.ymin, blockIndex: ph.blockIndex });
    }
  }

  anchors.sort((a, b) => a.ymin - b.ymin || a.blockIndex - b.blockIndex);

  const inserts: Array<DiagramInsertion & { ymin: number }> = [];
  selections.forEach((sel, selectionIndex) => {
    if (seen.has(selectionIndex)) return;
    const ymin = sel.bounds.ymin;
    let beforeBlock: number;
    if (anchors.length === 0) {
      beforeBlock = blockCount;
    } else {
      let above: { ymin: number; blockIndex: number } | undefined;
      for (const a of anchors) {
        if (a.ymin <= ymin) above = a;
        else break;
      }
      beforeBlock = above ? above.blockIndex + 1 : anchors[0].blockIndex;
    }
    inserts.push({ selectionIndex, beforeBlock: Math.max(0, Math.min(blockCount, beforeBlock)), ymin });
  });

  inserts.sort((a, b) => a.beforeBlock - b.beforeBlock || a.ymin - b.ymin);
  return {
    decisions,
    inserts: inserts.map(({ selectionIndex, beforeBlock }) => ({ selectionIndex, beforeBlock })),
  };
}

/** Default alt text when neither the model nor the user described a diagram. */
export const DEFAULT_DIAGRAM_ALT = 'Diagram from notes';

export interface RenderableDiagram {
  id: string;
  editedBase64: string;
  alt: string;
  width: number;
}

const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i;

/** Only allow inline raster data URLs as diagram image sources. */
export function safeImageSrc(src: unknown): string {
  return typeof src === 'string' && DATA_IMAGE_RE.test(src) ? src : '';
}

/** Diagram width is a percentage; the editor slider allows up to 300%. */
export const MAX_DIAGRAM_WIDTH = 300;

/**
 * HTML for one inline diagram: the image plus a visible description.
 * All user/model supplied text is escaped. `selfStyled` adds inline styles so the
 * snippet looks right when pasted somewhere without the export stylesheet.
 */
export function renderDiagramHtml(diag: RenderableDiagram, options: { selfStyled?: boolean } = {}): string {
  const width = clampNumber(diag.width, 5, MAX_DIAGRAM_WIDTH, 100);
  const alt = diag.alt || '';
  const src = escapeAttr(safeImageSrc(diag.editedBase64));
  const imgStyle = 'max-width: 100%; height: auto; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);';
  if (options.selfStyled) {
    return `
          <div class="inline-diagram-container" style="width: ${width}%; margin-left: auto; margin-right: auto; margin-top: 30px; margin-bottom: 30px;">
            <img src="${src}" alt="${escapeAttr(alt)}" style="${imgStyle}">
            ${alt ? `
            <div class="visual-desc" style="text-align: left; font-size: 0.9em; margin-top: 15px; padding: 15px; background-color: #f8f9fa; border-left: 5px solid #6c757d; border-radius: 4px;">
              <strong style="display: block; margin-bottom: 5px; text-transform: uppercase; font-size: 0.75em; letter-spacing: 0.05em; color: #4a5568;">Visual Description:</strong>
              <span style="color: #2d3748; line-height: 1.5;">${escapeHtml(alt)}</span>
            </div>` : ''}
          </div>
        `;
  }
  return `
          <div class="inline-diagram-container" style="width: ${width}%; margin: 30px auto;">
            <img src="${src}" alt="${escapeAttr(alt)}" style="${imgStyle}">
            ${alt ? `
            <div class="visual-desc">
              <strong>Visual Description:</strong>
              <span>${escapeHtml(alt)}</span>
            </div>` : ''}
          </div>
        `;
}

/** Matches an opening placeholder tag, capturing its id, plus an optional text-only body and closing tag. */
const PLACEHOLDER_RE = /<diagram-placeholder\b[^>]*?\bid\s*=\s*(["'])(.*?)\1[^>]*>(?:[^<]*<\/diagram-placeholder>)?/gi;

/**
 * Replace each `<diagram-placeholder id="...">` whose id matches a diagram with the
 * rendered figure. Unmatched placeholders are left untouched. Uses a function
 * replacer so `$&`-style sequences in alt text are never interpreted.
 */
export function replaceDiagramPlaceholders<T extends { id: string }>(
  html: string,
  diagrams: T[],
  render: (diag: NoInfer<T>) => string,
): string {
  if (!diagrams.length) return html;
  const byId = new Map(diagrams.map((d) => [d.id, d] as const));
  return html.replace(PLACEHOLDER_RE, (whole: string, _quote: string, id: string) => {
    const diag = byId.get(id);
    return diag ? render(diag) : whole;
  });
}

/**
 * Split HTML into text segments and diagram references, in order, so a UI can
 * render an editor component at each placeholder position.
 */
export function splitByPlaceholders(html: string): Array<{ type: 'html'; html: string } | { type: 'diagram'; id: string }> {
  const parts: Array<{ type: 'html'; html: string } | { type: 'diagram'; id: string }> = [];
  let last = 0;
  html.replace(PLACEHOLDER_RE, (whole: string, _quote: string, id: string, offset: number) => {
    if (offset > last) parts.push({ type: 'html', html: html.slice(last, offset) });
    parts.push({ type: 'diagram', id });
    last = offset + whole.length;
    return whole;
  });
  if (last < html.length) parts.push({ type: 'html', html: html.slice(last) });
  return parts;
}
