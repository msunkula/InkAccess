/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/** Shared data types for the conversion pipeline, export and UI. */

export interface StylingOptions {
  primaryColor: string;
  fontFamily: string;
  contentMaxWidth: string;
  lineHeight: string;
  fontSize: string;
}

export interface AccessibilityIssue {
  type: 'error' | 'warning';
  message: string;
}

export interface DiagramData {
  id: string;
  originalBase64: string;
  editedBase64: string;
  alt: string;
  width: number; // percentage 0-100
  title?: string; // short title suggested by "Refine with AI"
  needsReview?: boolean; // true when the model omitted this diagram and it was placed automatically
}

export interface ManualSelection {
  id: string;
  points: { x: number; y: number }[]; // Normalized 0-1000
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number }; // Normalized 0-1000
  alt?: string;
}

export interface PagePreview {
  pageNumber: number;
  imageBase64: string;
  width: number;
  height: number;
}

/** 'interrupted' = the page was still pending/processing when an autosaved session was last saved. */
export type PageStatus = 'ok' | 'error' | 'cancelled' | 'interrupted';

export interface PageResult {
  pageNumber: number;
  imageBase64: string;
  /** Source of truth for the page text: Markdown + LaTeX + [[...]] markers (absent on legacy/error results). */
  markdown?: string;
  /** Derived from `markdown` by the deterministic builder (markdown.ts); what preview/export render. */
  htmlContent: string;
  accessibilityIssues: AccessibilityIssue[];
  diagrams: DiagramData[];
  status: PageStatus; // 'error' / 'cancelled' pages have no usable htmlContent
  error?: string; // user-facing reason when status !== 'ok'
  warnings?: string[]; // non-fatal problems worth reviewing (trimmed loop, failed re-run, ...)
}

/** How a page is converted. */
export type ConversionMode = 'transcription' | 'inline-diagrams' | 'side-by-side';
/** How diagrams are located on a page in inline-diagrams mode. */
export type DetectionMode = 'manual' | 'auto';
/** Document layout for preview/export. */
export type LayoutFormat = 'continuous' | 'paginated';
export type SpeedPreset = 'turbo' | 'quality';
export type CustomizeSubMode = 'inline' | 'notes';
export type AppStep = 'upload' | 'select' | 'processing' | 'results';
export type ProcessingPhase = 'reading' | 'detecting' | 'converting' | 'cleaning';
export type StreamTab = 'rendered' | 'raw';
export type ModalViewMode = 'editor' | 'preview' | 'split';
export type ResultViewMode = 'preview' | 'code';

/** App.startConversion; `onlyPages` re-runs just those pages and keeps every other result. */
export type StartConversionFn = (
  providedSelections?: Record<number, ManualSelection[]>,
  providedPreviews?: PagePreview[],
  options?: { onlyPages?: number[] }
) => Promise<void>;

/** App.handleApplyChanges ("Request AI Changes" for one page or all pages). */
export type ApplyChangesFn = (userRequest: string, pageNumber?: number | 'all') => Promise<void>;
