/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, ChevronDown, ChevronUp, ArrowRight, StickyNote } from 'lucide-react';
import { cn } from '../lib/cn.ts';
import {
  collectReviewItems,
  groupByPage,
  REVIEW_KIND_LABELS,
  reviewTargetId,
  stepIndex,
  canMoveAltToNotes,
  type ReviewItem,
} from '../lib/review.ts';
import type { PageResult } from '../lib/types.ts';

export interface ReviewQueueProps {
  results: PageResult[];
  /** Move a figure's overlong alt text into the page notes (replacing it with a short alt). */
  onMoveToNotes: (page: number, diagramId: string) => void;
  /** Optional math rendering errors per page number. */
  mathErrors?: Record<number, string[]>;
}

/** Scroll to and focus the element a review item points at (figure editor, else the page card). */
function focusItem(item: ReviewItem): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(reviewTargetId(item)) || document.getElementById(reviewTargetId({ page: item.page }));
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  (el as HTMLElement).focus({ preventScroll: true });
}

/** Collapsible, document-wide list of things to check, grouped by page. Alt+] / Alt+[ step through it. */
export const ReviewQueue = ({ results, onMoveToNotes, mathErrors }: ReviewQueueProps) => {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(-1);

  const items = useMemo(() => collectReviewItems(results, mathErrors), [results, mathErrors]);
  const groups = useMemo(() => groupByPage(items), [items]);

  // Keep the cursor in range when the list changes
  useEffect(() => {
    if (current >= items.length) setCurrent(items.length ? items.length - 1 : -1);
  }, [items.length, current]);

  // Alt+] next, Alt+[ previous (works anywhere in the results view)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      let dir: 1 | -1 | 0 = 0;
      if (e.key === ']' || e.code === 'BracketRight') dir = 1;
      else if (e.key === '[' || e.code === 'BracketLeft') dir = -1;
      if (!dir || items.length === 0) return;
      e.preventDefault();
      const next = stepIndex(current, items.length, dir);
      setCurrent(next);
      if (next >= 0) focusItem(items[next]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, current]);

  const count = items.length;
  let flatIndex = -1;

  return (
    <section
      aria-label="Review queue"
      className="bg-white/5 border border-white/10 rounded-[32px] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-controls="review-queue-list"
        className="w-full flex items-center justify-between gap-4 px-8 py-5 hover:bg-white/5 transition-colors"
      >
        <span className="flex items-center gap-3">
          <ClipboardCheck className={cn("w-5 h-5", count ? "text-amber-400" : "text-emerald-500")} aria-hidden="true" />
          <span className="text-xs font-black uppercase tracking-[0.2em] text-white">Review</span>
          <span
            className={cn(
              "px-2.5 py-0.5 rounded-full text-[10px] font-black border",
              count ? "bg-amber-500/15 text-amber-300 border-amber-500/30" : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
            )}
          >
            {count ? `${count} to check` : 'All clear'}
          </span>
        </span>
        <span className="flex items-center gap-3 text-[10px] text-stone-500 uppercase tracking-widest">
          <span className="hidden md:inline">Alt+] next · Alt+[ previous</span>
          {open ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
        </span>
      </button>

      {open && (
        <div id="review-queue-list" className="px-8 pb-6 space-y-6 max-h-[50vh] overflow-auto">
          {count === 0 && (
            <p className="text-sm text-stone-400">Nothing to review: no flagged figures, alt text, illegible text or accessibility issues.</p>
          )}
          {groups.map(group => (
            <div key={group.page} className="space-y-2">
              <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Page {group.page}</h4>
              <ul className="space-y-2">
                {group.items.map((item, i) => {
                  flatIndex += 1;
                  const idx = flatIndex;
                  const diagram = item.target
                    ? results.find(r => r.pageNumber === item.page)?.diagrams.find(d => d.id === item.target)
                    : undefined;
                  const showMove = item.kind === 'alt-quality' && !!diagram && canMoveAltToNotes(diagram.alt || '');
                  return (
                    <li
                      key={`${group.page}-${i}`}
                      className={cn(
                        "flex items-start gap-3 rounded-2xl border px-4 py-3",
                        idx === current ? "border-amber-400/60 bg-amber-500/10" : "border-white/10 bg-black/20"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => { setCurrent(idx); focusItem(item); }}
                        className="flex-1 text-left flex items-start gap-3 group"
                      >
                        <span className="shrink-0 mt-0.5 px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-black uppercase tracking-widest text-stone-300">
                          {REVIEW_KIND_LABELS[item.kind]}
                        </span>
                        <span className="text-sm text-stone-200 group-hover:text-white">{item.message}</span>
                        <ArrowRight className="w-4 h-4 mt-0.5 shrink-0 text-stone-500 group-hover:text-white" aria-hidden="true" />
                      </button>
                      {showMove && (
                        <button
                          type="button"
                          onClick={() => onMoveToNotes(item.page, item.target!)}
                          className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-black uppercase tracking-widest text-white border border-white/10"
                          title="Put the long alt text in the page text after the figure and use a short alt"
                        >
                          <StickyNote className="w-3.5 h-3.5" aria-hidden="true" />
                          Move to notes
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
