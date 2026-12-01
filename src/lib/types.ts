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

export type FigureAlign = 'left' | 'center' | 'right';

/** A normalized (0-1000) page point. */
export interface NormPoint {
  x: number;
  y: number;
}

export interface DiagramData {
  id: string;
  originalBase64: string;
  editedBase64: string;
  /** Short, plain-words alt text (about 125 characters, no LaTeX). */
  alt: string;
  width: number; // percentage of the text column, 10-100
  /** Short visible title (about 12 words); may contain \( \) math. */
  title?: string;
  /** Detailed description (2-5 sentences); may contain \( \) math. Shown in a <details> block. */
  description?: string;
  /** Optional visible caption written by the user. */
  caption?: string;
  needsReview?: boolean; // true when the figure was placed/described automatically and should be checked
  /** True when the figure came from the ink-based detector rather than the model or the user. */
  autoDetected?: boolean;
  /** Horizontal placement; defaults to 'center'. */
  align?: FigureAlign;
  /** Let text flow beside a left/right aligned figure (un-floated on narrow screens). */
  wrap?: boolean;
  /** Lasso polygon (normalized page coordinates) the crop was clipped to. */
  maskPoints?: NormPoint[];
  /** Figures with the same rowId that sit next to each other are shown side by side. */
  rowId?: string;
  /** Sanitized SVG reconstruction from the optional Redraw pass (the sketch is always kept). */
  redrawSvg?: string;
  /** Model-reported confidence of the redraw, 0..1. */
  redrawConfidence?: number;
  /** Which version preview/export shows; defaults to 'image'. */
  redrawView?: RedrawView;
  /** Outcome of the last redraw: low-confidence redraws are listed in the review queue. */
  redrawStatus?: RedrawStatus;
}

/** Per-figure view switch for redrawn figures. */
export type RedrawView = 'image' | 'redrawn' | 'both';
/** 'reviewed' = a low-confidence redraw a person has looked at (picked a view). */
export type RedrawStatus = 'ok' | 'low-confidence' | 'failed' | 'reviewed';

export interface ManualSelection {
  id: string;
  points: { x: number; y: number }[]; // Normalized 0-1000
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number }; // Normalized 0-1000
  alt?: string;
  /** True for freehand lasso selections: the crop is clipped to `points`. */
  lasso?: boolean;
  /** True when found by the ink-based detector (not by the model or the user). */
  autoDetected?: boolean;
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
/** Auto-detect engine: Gemini boxes cross-checked with ink regions, or ink regions only (no API call). */
export type DetectionEngine = 'gemini-ink' | 'ink-only';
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
