/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Review queue: everything in a converted document that a person should look at,
 * collected from the page results (figures, alt text, illegible markers, accessibility
 * audit, failed pages), plus the "Move to notes" fix for overlong alt text.
 *
 * Pure code: safe to import from Node tests.
 */

import { altTextIssue, firstSentence, plainTitle, polishAlt } from './altText.ts';
import { parseDiagramIndex } from './diagrams.ts';
import type { AccessibilityIssue, DiagramData, PageStatus } from './types.ts';

export type ReviewKind =
  | 'page-error'
  | 'alt-missing'
  | 'alt-quality'
  | 'figure-review'
  | 'figure-redraw'
  | 'illegible'
  | 'heading-skip'
  | 'accessibility'
  | 'math-error';

export interface ReviewItem {
  /** Page number (1-based, as in PageResult.pageNumber). */
  page: number;
  kind: ReviewKind;
  message: string;
  /** Diagram id (e.g. "diag-0") when the item is about one figure. */
  target?: string;
}

/** The page fields the review needs. */
export interface ReviewablePage {
  pageNumber: number;
  status: PageStatus;
  error?: string;
  markdown?: string;
  diagrams?: Pick<DiagramData, 'id' | 'alt' | 'title' | 'needsReview' | 'autoDetected' | 'redrawStatus' | 'redrawConfidence'>[];
  accessibilityIssues?: AccessibilityIssue[];
}

/** Short user-facing labels for each kind. */
export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  'page-error': 'Page problem',
  'alt-missing': 'Missing alt text',
  'alt-quality': 'Alt text',
  'figure-review': 'Check figure',
  'figure-redraw': 'Redrawn figure',
  illegible: 'Illegible',
  'heading-skip': 'Heading order',
  accessibility: 'Accessibility',
  'math-error': 'Math',
};

const ILLEGIBLE_RE = /\[\[\s*illegible\b\s*(?::\s*([^\n]*?))?\s*\]\](?!\])/gi;

/** `[[illegible]]` / `[[illegible: guess]]` markers in page Markdown (guess '' when absent). */
export function illegibleMarkers(markdown: string): string[] {
  const out: string[] = [];
  for (const m of (markdown || '').matchAll(ILLEGIBLE_RE)) out.push((m[1] || '').replace(/\s+/g, ' ').trim());
  return out;
}

const figureLabel = (id: string): string => {
  const n = parseDiagramIndex(id);
  return n >= 0 ? `Figure ${n + 1}` : 'Figure';
};

/**
 * Collect review items in page order. `mathErrors` optionally maps a page number to
 * math rendering errors (e.g. from MathJax) for that page.
 */
export function collectReviewItems(pages: ReviewablePage[], mathErrors?: Record<number, string[]>): ReviewItem[] {
  const items: ReviewItem[] = [];
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  for (const p of sorted) {
    const page = p.pageNumber;
    if (p.status !== 'ok') {
      const reason =
        p.status === 'interrupted'
          ? 'Conversion was interrupted before this page finished.'
          : p.status === 'cancelled'
            ? 'Conversion was stopped before this page finished.'
            : p.error || 'This page could not be converted.';
      items.push({ page, kind: 'page-error', message: reason });
      continue;
    }

    for (const d of p.diagrams || []) {
      const label = figureLabel(d.id);
      const alt = (d.alt || '').trim();
      if (!alt) {
        items.push({ page, kind: 'alt-missing', message: `${label} has no alt text.`, target: d.id });
      } else {
        const issue = altTextIssue(alt);
        if (issue) items.push({ page, kind: 'alt-quality', message: `${label}: ${issue}`, target: d.id });
      }
      if (d.autoDetected) {
        items.push({ page, kind: 'figure-review', message: `${label} was found automatically; check that it is a real figure and that the crop is right.`, target: d.id });
      } else if (d.needsReview) {
        items.push({ page, kind: 'figure-review', message: `${label} was placed or described automatically; check its position and description.`, target: d.id });
      }
      if (d.redrawStatus === 'low-confidence') {
        const pct = typeof d.redrawConfidence === 'number' ? ` (${Math.round(d.redrawConfidence * 100)}% confidence)` : '';
        items.push({ page, kind: 'figure-redraw', message: `${label}: the redrawn version may not match the sketch${pct}, so the original image is shown. Compare them and pick a view.`, target: d.id });
      }
    }

    for (const guess of illegibleMarkers(p.markdown || '')) {
      items.push({
        page,
        kind: 'illegible',
        message: guess ? `Text marked illegible (best guess: "${guess}").` : 'Text marked illegible.',
      });
    }

    for (const issue of p.accessibilityIssues || []) {
      const kind: ReviewKind = /heading level skipped/i.test(issue.message) ? 'heading-skip' : 'accessibility';
      items.push({ page, kind, message: issue.message });
    }

    for (const err of mathErrors?.[page] || []) {
      items.push({ page, kind: 'math-error', message: err });
    }
  }
  return items;
}

/** Group items by page, keeping order. */
export function groupByPage(items: ReviewItem[]): Array<{ page: number; items: ReviewItem[] }> {
  const groups: Array<{ page: number; items: ReviewItem[] }> = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.page === item.page) last.items.push(item);
    else groups.push({ page: item.page, items: [item] });
  }
  return groups;
}

/** DOM id of the element a review item points at (see ResultPageCard / DiagramEditor). */
export function reviewTargetId(item: Pick<ReviewItem, 'page' | 'target'>): string {
  return item.target ? `diagram-${item.page}-${item.target}` : `page-card-${item.page}`;
}

/** Next/previous index with wrap-around; -1 when there are no items. */
export function stepIndex(current: number, count: number, direction: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

/** True when "Move to notes" makes sense: the alt is long or quotes a passage (not math-only problems). */
export function canMoveAltToNotes(alt: string): boolean {
  const issue = altTextIssue(alt);
  return !!issue && !/LaTeX/.test(issue);
}

/** A short alt for a figure whose long alt is moved into the notes. */
export function shortenedAlt(d: Pick<DiagramData, 'alt' | 'title'>): string {
  return polishAlt(plainTitle(d.title || '')) || polishAlt(plainTitle(firstSentence(d.alt || '')));
}

const FIGURE_MARKER_RE = /\[\[\s*FIGURE\s*(\d+)\b(?:[^\n]|\n(?![ \t]*\n))*?\]\](?!\])/gi;

/**
 * Insert `text` as its own paragraph right after the `[[FIGURE n ...]]` marker of figure
 * `figureIndex` (or at the end when the marker is missing). Returns the new Markdown.
 */
export function insertNoteAfterFigure(markdown: string, figureIndex: number, text: string): string {
  const note = (text || '').replace(/\s+/g, ' ').trim();
  if (!note) return markdown;
  let done = false;
  const out = (markdown || '').replace(FIGURE_MARKER_RE, (whole: string, n: string) => {
    if (done || Number(n) !== figureIndex) return whole;
    done = true;
    return `${whole}\n\n${note}`;
  });
  return done ? out : `${(markdown || '').trimEnd()}\n\n${note}`.trim();
}
