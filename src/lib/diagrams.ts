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
 * - replacing placeholders in an HTML string with rendered figures (grouping side-by-side rows).
 */

import { clampNumber, escapeAttr, escapeHtml } from './html.ts';
import { ALT_TARGET_LENGTH, plainTitle } from './altText.ts';
import { accessibleSvg } from './svg.ts';
import type { RedrawView } from './types.ts';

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
  title?: string;
  description?: string;
  caption?: string;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  rowId?: string;
  redrawSvg?: string;
  redrawView?: RedrawView;
}

/** What a figure shows: 'image' unless a redraw exists and another view was chosen. */
export function effectiveView(d: { redrawSvg?: string; redrawView?: RedrawView }): RedrawView {
  if (!d.redrawSvg || !d.redrawSvg.trim()) return 'image';
  return d.redrawView === 'redrawn' || d.redrawView === 'both' ? d.redrawView : 'image';
}

const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i;

/** Only allow inline raster data URLs as diagram image sources. */
export function safeImageSrc(src: unknown): string {
  return typeof src === 'string' && DATA_IMAGE_RE.test(src) ? src : '';
}

/** Diagram width is a percentage of the text column. */
export const MIN_DIAGRAM_WIDTH = 10;
export const MAX_DIAGRAM_WIDTH = 100;

/** Compare two strings ignoring case, punctuation and spacing. */
const sameWords = (a: string, b: string): boolean => {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return norm(a) !== '' && norm(a) === norm(b);
};

export interface RenderDiagramOptions {
  /** Inline styles so the snippet looks right without the export stylesheet. */
  selfStyled?: boolean;
  /** The figure is inside a `.fig-row` (side by side with others). */
  inRow?: boolean;
}

/**
 * HTML for one diagram as a semantic figure:
 *   <figure class="diagram align-X [wrap]"><img alt="short alt"><figcaption>
 *     [title] [caption] <details><summary>Detailed description</summary>...</details>
 *   </figcaption></figure>
 * The title is aria-hidden when it reads the same as the alt (so it is not announced twice).
 * Legacy diagrams with only a long alt show that alt as the detailed description.
 * All user/model supplied text is escaped; `\( \)` math stays as text for MathJax.
 */
export function renderDiagramHtml(diag: RenderableDiagram, options: RenderDiagramOptions = {}): string {
  const { selfStyled = false, inRow = false } = options;
  const width = Math.round(clampNumber(diag.width, MIN_DIAGRAM_WIDTH, MAX_DIAGRAM_WIDTH, 100));
  const alt = (diag.alt || '').trim();
  const title = (diag.title || '').trim();
  const caption = (diag.caption || '').trim();
  const description = (diag.description ?? '').trim() || (alt.length > ALT_TARGET_LENGTH ? alt : '');
  const align = diag.align === 'left' || diag.align === 'right' ? diag.align : 'center';
  const wrap = !!diag.wrap && align !== 'center' && !inRow;
  const src = escapeAttr(safeImageSrc(diag.editedBase64));

  const s = (css: string): string => (selfStyled ? ` style="${css}"` : '');
  const titleHidden = title && sameWords(plainTitle(title), alt) ? ' aria-hidden="true"' : '';

  const captionParts: string[] = [];
  if (title) captionParts.push(`<span class="fig-title"${titleHidden}${s('display: block; font-weight: 600; color: #2d3748;')}>${escapeHtml(title)}</span>`);
  if (caption) captionParts.push(`<span class="fig-caption"${s('display: block;')}>${escapeHtml(caption)}</span>`);
  if (description) {
    captionParts.push(
      `<details class="fig-details"${s('margin-top: 0.4em;')}><summary${s('cursor: pointer; font-weight: 600; color: #4a5568;')}>Detailed description</summary>` +
      `<div class="fig-desc"${s('margin-top: 0.4em; line-height: 1.5; color: #2d3748;')}>${escapeHtml(description)}</div></details>`,
    );
  }

  let figureCss: string;
  if (inRow) {
    figureCss = 'flex: 1 1 0; min-width: 0; margin: 0;';
  } else if (wrap) {
    figureCss = align === 'left'
      ? `width: ${width}%; float: left; margin: 0.3em 1.5em 1em 0;`
      : `width: ${width}%; float: right; margin: 0.3em 0 1em 1.5em;`;
  } else {
    const margins = align === 'left' ? 'margin: 1.5em auto 1.5em 0;' : align === 'right' ? 'margin: 1.5em 0 1.5em auto;' : 'margin: 1.5em auto;';
    figureCss = `width: ${width}%; ${margins}`;
  }
  // The width is always set inline (it is per figure); the rest only when self-styled
  const style = selfStyled ? `${figureCss} max-width: 100%;` : inRow ? '' : `width: ${width}%;`;
  const classes = `diagram align-${align}${wrap ? ' wrap' : ''}`;
  const imgStyle = s('display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: 8px;');
  const figcaption = captionParts.length
    ? `<figcaption${s('margin-top: 0.5em; font-size: 0.9em; color: #4a5568; text-align: left;')}>${captionParts.join('')}</figcaption>`
    : '';

  const img = `<img src="${src}" alt="${escapeAttr(alt)}"${imgStyle}>`;
  // Redrawn SVG (sanitized again here): instead of the image, or below it ("both")
  let media = img;
  const view = effectiveView(diag);
  if (view !== 'image') {
    const svg = accessibleSvg(diag.redrawSvg || '', {
      label: view === 'both' ? `Redrawn version: ${alt}` : alt,
    });
    if (svg) {
      const svgBox = `<div class="fig-svg"${s('display: block; max-width: 100%; margin: 0.5em auto 0;')}>${svg}</div>`;
      media = view === 'both' ? `${img}${svgBox}` : svgBox;
    }
  }

  return `<figure class="${classes}"${style ? ` style="${style}"` : ''}>${media}${figcaption}</figure>`;
}

/** Wrapper for figures shown side by side. */
export function renderFigureRow(inner: string, options: { selfStyled?: boolean } = {}): string {
  const style = options.selfStyled ? ' style="display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-start; margin: 1.5em 0;"' : '';
  return `<div class="fig-row"${style}>${inner}</div>`;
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
 * Like replaceDiagramPlaceholders, but consecutive placeholders (only whitespace between
 * them) whose diagrams share a `rowId` are rendered together inside one row wrapper.
 */
export function renderPlaceholdersWithRows<T extends { id: string; rowId?: string }>(
  html: string,
  diagrams: T[],
  render: (diag: NoInfer<T>, inRow: boolean) => string,
  wrapRow: (inner: string) => string,
): string {
  if (!diagrams.length) return html;
  const byId = new Map(diagrams.map((d) => [d.id, d] as const));
  const matches = [...html.matchAll(PLACEHOLDER_RE)];
  let out = '';
  let last = 0;
  let i = 0;
  while (i < matches.length) {
    const m = matches[i];
    const start = m.index ?? 0;
    out += html.slice(last, start);
    const diag = byId.get(m[2]);
    if (!diag) {
      out += m[0];
      last = start + m[0].length;
      i += 1;
      continue;
    }
    const group: T[] = [diag];
    let j = i;
    while (diag.rowId && j + 1 < matches.length) {
      const cur = matches[j];
      const next = matches[j + 1];
      const between = html.slice((cur.index ?? 0) + cur[0].length, next.index ?? 0);
      const nextDiag = byId.get(next[2]);
      if (!/^\s*$/.test(between) || !nextDiag || nextDiag.rowId !== diag.rowId) break;
      group.push(nextDiag);
      j += 1;
    }
    out += group.length > 1 ? wrapRow(group.map((d) => render(d, true)).join('')) : render(diag, false);
    last = (matches[j].index ?? 0) + matches[j][0].length;
    i = j + 1;
  }
  return out + html.slice(last);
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
