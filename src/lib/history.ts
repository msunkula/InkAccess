/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Per-page undo / redo history for page edits (manual edits, AI "Request changes",
 * re-conversion, alt text moves). Immutable and bounded: each operation returns a
 * new history object, and the oldest snapshots are dropped past the limit.
 */

import type { PageResult } from './types.ts';

/** The editable parts of a page result. */
export type PageSnapshot = Pick<PageResult, 'markdown' | 'htmlContent' | 'accessibilityIssues' | 'diagrams' | 'warnings' | 'status' | 'error'>;

export interface PageHistory {
  past: PageSnapshot[];
  future: PageSnapshot[];
}

export const HISTORY_LIMIT = 50;

export const emptyHistory = (): PageHistory => ({ past: [], future: [] });

/** Copies the editable fields of a page (diagrams are copied one level deep). */
export const snapshotOf = (page: PageResult): PageSnapshot => ({
  markdown: page.markdown,
  htmlContent: page.htmlContent,
  accessibilityIssues: page.accessibilityIssues ? [...page.accessibilityIssues] : page.accessibilityIssues,
  diagrams: page.diagrams ? page.diagrams.map(d => ({ ...d })) : page.diagrams,
  warnings: page.warnings ? [...page.warnings] : page.warnings,
  status: page.status,
  error: page.error,
});

/** Applies a snapshot to a page, keeping everything else (page number, image). */
export const applySnapshot = (page: PageResult, snap: PageSnapshot): PageResult => ({ ...page, ...snap });

const sameSnapshot = (a: PageSnapshot | undefined, b: PageSnapshot): boolean =>
  !!a && a.markdown === b.markdown && a.htmlContent === b.htmlContent &&
  JSON.stringify(a.diagrams ?? null) === JSON.stringify(b.diagrams ?? null);

/**
 * Records the state *before* an edit. Clears the redo stack. Consecutive identical
 * snapshots are stored once.
 */
export const pushHistory = (h: PageHistory | undefined, before: PageSnapshot, limit = HISTORY_LIMIT): PageHistory => {
  const base = h ?? emptyHistory();
  if (sameSnapshot(base.past[base.past.length - 1], before)) {
    return { past: base.past, future: [] };
  }
  const past = [...base.past, before];
  while (past.length > limit) past.shift();
  return { past, future: [] };
};

export const canUndo = (h: PageHistory | undefined): boolean => !!h && h.past.length > 0;
export const canRedo = (h: PageHistory | undefined): boolean => !!h && h.future.length > 0;

/** Steps back: returns the snapshot to restore and the new history, or null if nothing to undo. */
export const undoHistory = (h: PageHistory | undefined, current: PageSnapshot): { history: PageHistory; snapshot: PageSnapshot } | null => {
  if (!canUndo(h)) return null;
  const past = h.past.slice(0, -1);
  const snapshot = h.past[h.past.length - 1];
  return { history: { past, future: [current, ...h.future] }, snapshot };
};

/** Steps forward again after an undo. */
export const redoHistory = (h: PageHistory | undefined, current: PageSnapshot, limit = HISTORY_LIMIT): { history: PageHistory; snapshot: PageSnapshot } | null => {
  if (!canRedo(h)) return null;
  const [snapshot, ...future] = h.future;
  const past = [...h.past, current];
  while (past.length > limit) past.shift();
  return { history: { past, future }, snapshot };
};

/** Keyboard mapping used by the result cards: 'undo', 'redo' or null. */
export const historyKeyAction = (e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean }): 'undo' | 'redo' | null => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
};
