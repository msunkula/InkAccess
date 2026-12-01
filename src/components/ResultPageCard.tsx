/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  AlertCircle,
  Wand2,
  RefreshCw,
  Edit3,
  Copy,
  X,
  AlertTriangle,
  Undo2,
  Redo2,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { sanitizeHtml } from '../lib/sanitize.ts';
import { splitByPlaceholders } from '../lib/diagrams.ts';
import { getTemplateCss } from '../lib/templateCss.ts';
import { renderPageHtml } from '../lib/export.ts';
import { historyKeyAction } from '../lib/history.ts';
import { markdownBlocks, type MarkdownBlock } from '../lib/markdown.ts';
import { replaceBlock, splitBlockAt, mergeWithNext, splitBlocks, blockKind, BLOCK_KIND_LABELS } from '../lib/blocks.ts';
import { typesetMath } from '../lib/mathjaxBrowser.ts';
import type { StylingOptions, PageResult, ConversionMode, ResultViewMode, StartConversionFn, ApplyChangesFn, DiagramData } from '../lib/types.ts';
import { DiagramEditor } from './DiagramEditor';
import { RequestChangesSection } from './RequestChangesSection';
import { BlockEditor } from './BlockEditor';

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

export interface ResultPageCardProps {
  key?: string | number; // allowed for list rendering (no @types/react JSX key typing in this project)
  res: PageResult;
  results: PageResult[];
  setResults: SetState<PageResult[]>;
  isProcessing: boolean;
  viewMode: ResultViewMode;
  conversionMode: ConversionMode;
  stylingOptions: StylingOptions;
  pageRequestingChanges: number | null;
  setPageRequestingChanges: SetState<number | null>;
  setEditingPage: SetState<number | null>;
  setEditingHtml: SetState<string>;
  setIsEditingModalOpen: SetState<boolean>;
  renderStopButton: (label?: string) => React.ReactNode;
  renderWaitNotice: () => React.ReactNode;
  startConversion: StartConversionFn;
  handleApplyChanges: ApplyChangesFn;
  /** Per-page undo / redo of edits (manual edits, AI changes, re-conversion, alt moves). */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Click-to-edit: commit a new page Markdown (goes through the undoable history). */
  onMarkdownChange?: (pageNumber: number, markdown: string) => void;
}

/** Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) on a focused card, except while typing in a field. */
const isTypingTarget = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
};

/** Clicks on these (inside a block) keep their own behaviour instead of opening the editor. */
const INTERACTIVE_SELECTOR = 'a, button, summary, input, textarea, select, label';

/** The block being edited: its index, the source it was opened with, and a key for remounts. */
interface EditingBlock {
  index: number;
  source: string;
  nonce: number;
}

/** One page in the results view: the converted page, or an error card with a per-page retry. */
export const ResultPageCard = ({
  res,
  results,
  setResults,
  isProcessing,
  viewMode,
  conversionMode,
  stylingOptions,
  pageRequestingChanges,
  setPageRequestingChanges,
  setEditingPage,
  setEditingHtml,
  setIsEditingModalOpen,
  renderStopButton,
  renderWaitNotice,
  startConversion,
  handleApplyChanges,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onMarkdownChange
}: ResultPageCardProps) => {
  // Click-to-edit state (hooks stay above the early return for non-ok pages)
  const [editing, setEditing] = useState<EditingBlock | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const wasEditingRef = useRef(false);

  // Source map of the page: one entry per top-level Markdown block (legacy HTML pages have none)
  const blockEditingEnabled = !!onMarkdownChange;
  const blocks = useMemo<MarkdownBlock[] | null>(() => {
    if (res.status !== 'ok' || res.markdown === undefined || !blockEditingEnabled) return null;
    return markdownBlocks(res.markdown, { figures: conversionMode === 'inline-diagrams' ? 'placeholder' : 'describe' });
  }, [res.status, res.markdown, conversionMode, blockEditingEnabled]);

  // A block that was swapped for the editor comes back as raw HTML: typeset its math again
  useEffect(() => {
    if (editing) {
      wasEditingRef.current = true;
      return;
    }
    if (!wasEditingRef.current) return;
    wasEditingRef.current = false;
    if (viewMode !== 'preview' || !previewRef.current) return;
    typesetMath([previewRef.current]).catch((err) => console.warn('MathJax typesetting failed:', err));
  }, [editing, viewMode]);

  // Leave edit mode when the page is re-processed or the preview is hidden
  useEffect(() => {
    if (isProcessing || viewMode !== 'preview') setEditing(null);
  }, [isProcessing, viewMode]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isProcessing || isTypingTarget(e.target)) return;
    const action = historyKeyAction(e);
    if (action === 'undo' && canUndo && onUndo) {
      e.preventDefault();
      onUndo();
    } else if (action === 'redo' && canRedo && onRedo) {
      e.preventDefault();
      onRedo();
    }
  };

  // Cancelled and interrupted pages are not failures: grey card instead of red
  const isNeutral = res.status === 'cancelled' || res.status === 'interrupted';
  const statusLabel = res.status === 'cancelled' ? 'Cancelled' : res.status === 'interrupted' ? 'Interrupted' : 'Conversion failed';
  const defaultMessage = res.status === 'cancelled'
    ? 'This page was not converted because the run was stopped.'
    : res.status === 'interrupted'
      ? 'This page was not finished when the session was saved.'
      : 'This page could not be converted.';
  if (res.status !== 'ok') return (
                    // Failed, cancelled or interrupted page: error card with a per-page retry
                    <div
                      key={res.pageNumber}
                      id={`page-card-${res.pageNumber}`}
                      tabIndex={-1}
                      role="group"
                      aria-label={`Page ${res.pageNumber} ${res.status === 'error' ? 'failed' : res.status}`}
                      onKeyDown={handleKeyDown}
                      className={cn(
                        "rounded-[48px] p-12 border flex flex-col md:flex-row gap-8 items-start",
                        isNeutral ? "bg-white/5 border-white/10" : "bg-red-500/10 border-red-500/20"
                      )}
                    >
                      <img
                        src={res.imageBase64}
                        alt={`Original page ${res.pageNumber}`}
                        className="w-40 aspect-[3/4] object-cover rounded-2xl border border-white/10 opacity-80 shrink-0"
                      />
                      <div className="flex-1 space-y-4">
                        <div className="flex items-center gap-3">
                          <AlertCircle className={cn("w-5 h-5", isNeutral ? "text-stone-400" : "text-red-400")} aria-hidden="true" />
                          <h3 className="text-xl font-bold">
                            Page {res.pageNumber}: {statusLabel}
                          </h3>
                        </div>
                        <p className={cn("text-sm leading-relaxed", isNeutral ? "text-stone-400" : "text-red-200/90")}>
                          {res.error || defaultMessage}
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => startConversion(undefined, undefined, { onlyPages: [res.pageNumber] })}
                            className="flex items-center gap-2 bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            Retry page {res.pageNumber}
                          </button>
                          {canUndo && onUndo && (
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={onUndo}
                              aria-label={`Undo the last change to page ${res.pageNumber}`}
                              className="flex items-center gap-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-stone-300 px-4 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
                            >
                              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Undo
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
  );

  // Diagram edits (crop, alt, layout, redraw view) update the page in place
  const updateDiagram = (diagId: string, updates: Partial<DiagramData>) => {
    setResults(prev => prev.map(p =>
      p.pageNumber === res.pageNumber
        ? {
          ...p,
          diagrams: p.diagrams.map(d => d.id === diagId ? { ...d, ...updates } : d)
        }
        : p
    ));
  };

  const renderDiagram = (diagId: string) => {
    const diagram = res.diagrams.find(d => d.id === diagId);
    if (!diagram) return null;
    return (
      <DiagramEditor
        key={diagId}
        diagram={diagram}
        pageNumber={res.pageNumber}
        pageMarkdown={res.markdown}
        onUpdate={(updates) => updateDiagram(diagId, updates)}
      />
    );
  };

  // --- Click-to-edit -------------------------------------------------------

  const openBlock = (block: MarkdownBlock) => {
    if (isProcessing || !onMarkdownChange) return;
    setEditing(prev => ({ index: block.index, source: block.source, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  /** The block index to edit now: the opened index, or where its source moved to (e.g. after an undo elsewhere). */
  const resolveIndex = (state: EditingBlock): number => {
    const current = blocks || [];
    if (current[state.index]?.source === state.source) return state.index;
    const found = current.findIndex(b => b.source === state.source);
    return found >= 0 ? found : state.index;
  };

  /** Commit a block edit and optionally keep editing the block at `result.index`. */
  const commitBlockEdit = (markdown: string, nextIndex: number | null) => {
    if (!onMarkdownChange) return;
    if (markdown !== res.markdown) onMarkdownChange(res.pageNumber, markdown);
    if (nextIndex === null) {
      setEditing(null);
      return;
    }
    const source = splitBlocks(markdown)[nextIndex];
    setEditing(prev => (source === undefined ? null : { index: nextIndex, source, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const saveBlock = (text: string) => {
    if (!editing || res.markdown === undefined) return;
    if (text === editing.source) {
      setEditing(null);
      return;
    }
    const result = replaceBlock(res.markdown, resolveIndex(editing), text);
    commitBlockEdit(result.markdown, null);
  };

  const splitBlock = (text: string, cursor: number): boolean => {
    if (!editing || res.markdown === undefined) return false;
    const result = splitBlockAt(res.markdown, resolveIndex(editing), text, cursor);
    if (!result) return false;
    commitBlockEdit(result.markdown, result.index);
    return true;
  };

  const mergeBlock = (text: string): boolean => {
    if (!editing || res.markdown === undefined) return false;
    const result = mergeWithNext(res.markdown, resolveIndex(editing), text);
    if (!result) return false;
    commitBlockEdit(result.markdown, result.index);
    return true;
  };

  const blockClass = "relative -mx-3 px-3 rounded-lg cursor-text transition-colors hover:bg-amber-50 hover:ring-1 hover:ring-amber-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400";

  const renderBlock = (block: MarkdownBlock, total: number) => {
    const kind = blockKind(block.source);
    const label = BLOCK_KIND_LABELS[kind];

    if (editing && resolveIndex(editing) === block.index) {
      return (
        <BlockEditor
          key={`edit-${editing.nonce}`}
          initialSource={editing.source}
          kind={kind}
          index={block.index}
          pageNumber={res.pageNumber}
          canMerge={block.index < total - 1}
          onSave={saveBlock}
          onCancel={() => setEditing(null)}
          onSplit={splitBlock}
          onMerge={mergeBlock}
        />
      );
    }

    if (!block.html.trim()) return null;
    const safe = sanitizeHtml(block.html);
    const parts = conversionMode === 'inline-diagrams' ? splitByPlaceholders(safe) : null;

    // A block holding an interactive diagram editor: no whole-block click, a small edit button instead
    if (parts && parts.some(p => p.type === 'diagram')) {
      return (
        <div key={`b-${block.index}`} data-block={block.index} className="not-prose relative">
          {parts.map((part, idx) =>
            part.type === 'diagram'
              ? renderDiagram(part.id)
              : <div key={idx} className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: part.html }} />
          )}
          <div className="flex justify-end -mt-6 mb-6">
            <button
              type="button"
              onClick={() => openBlock(block)}
              disabled={isProcessing}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100 hover:bg-stone-200 border border-stone-200 text-stone-500 hover:text-stone-800 text-[10px] font-bold uppercase tracking-widest transition-colors disabled:opacity-40"
            >
              <Edit3 className="w-3 h-3" aria-hidden="true" />
              Edit figure marker
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        key={`b-${block.index}`}
        data-block={block.index}
        tabIndex={0}
        role="group"
        aria-label={`${label.charAt(0).toUpperCase()}${label.slice(1)} block. Press Enter to edit.`}
        title="Click to edit this block"
        className={blockClass}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) return;
          // Selecting text to copy should not open the editor
          const selection = typeof window !== 'undefined' ? window.getSelection() : null;
          if (selection && selection.toString().trim()) return;
          openBlock(block);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openBlock(block);
          }
        }}
        dangerouslySetInnerHTML={{ __html: safe }}
      />
    );
  };

  return (
                    <div
                      key={res.pageNumber}
                      id={`page-card-${res.pageNumber}`}
                      tabIndex={-1}
                      onKeyDown={handleKeyDown}
                      className="relative space-y-12 bg-white/5 rounded-[48px] p-16 border border-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                      {isProcessing && (
                        <div className="absolute inset-0 z-10 bg-black/40 backdrop-blur-[2px] rounded-[48px] flex items-center justify-center">
                          <div className="flex flex-col items-center gap-4">
                            <Loader2 className="w-12 h-12 text-emerald-500 animate-spin" />
                            <span className="text-xs font-black uppercase tracking-widest text-white">Updating Page {res.pageNumber}...</span>
                            {renderWaitNotice()}
                            {renderStopButton()}
                          </div>
                        </div>
                      )}
                      <div className={cn(
                        "grid grid-cols-1 gap-16 items-start",
                        (conversionMode === 'transcription' || conversionMode === 'side-by-side') ? "lg:grid-cols-12" : "lg:grid-cols-1"
                      )}>
                        {/* Original Thumbnail (Reference) - Only show in transcription or side-by-side mode */}
                        {(conversionMode === 'transcription' || conversionMode === 'side-by-side') && (
                          <div className="lg:col-span-4 space-y-6">
                            <div className="sticky top-48">
                              <div className="relative aspect-[3/4] overflow-hidden rounded-[32px] border-4 border-white/10 shadow-2xl">
                                <img
                                  src={res.imageBase64}
                                  alt={`Original page ${res.pageNumber}`}
                                  className="w-full h-full object-cover opacity-90 hover:opacity-100 transition-opacity"
                                />
                                <div className="absolute top-6 left-6 bg-black/80 backdrop-blur-md px-4 py-2 rounded-full border border-white/20">
                                  <span className="text-xs font-black uppercase tracking-widest">Original Page {res.pageNumber}</span>
                                </div>
                              </div>
                              {/* Accessibility status now lives in the document-wide Review queue */}
                            </div>
                          </div>
                        )}

                        {/* Preview (Full Width Content) */}
                        <div className={cn(
                          "space-y-8",
                          (conversionMode === 'transcription' || conversionMode === 'side-by-side') ? "lg:col-span-8" : "lg:col-span-12 max-w-4xl mx-auto w-full"
                        )}>
                          <div className="flex items-center justify-between">
                            <h3 className="text-xl font-bold">Page {res.pageNumber}</h3>
                            <div className="flex items-center gap-3">
                              {(onUndo || onRedo) && (
                                <div className="flex items-center bg-white/5 rounded-full border border-white/10" role="group" aria-label={`Page ${res.pageNumber} history`}>
                                  <button
                                    type="button"
                                    onClick={onUndo}
                                    disabled={!canUndo || isProcessing}
                                    aria-label={`Undo the last change to page ${res.pageNumber}`}
                                    title="Undo (Ctrl+Z)"
                                    className="p-2 pl-3 text-stone-400 hover:text-white disabled:opacity-30 disabled:hover:text-stone-400 transition-colors"
                                  >
                                    <Undo2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={onRedo}
                                    disabled={!canRedo || isProcessing}
                                    aria-label={`Redo the change to page ${res.pageNumber}`}
                                    title="Redo (Ctrl+Y)"
                                    className="p-2 pr-3 text-stone-400 hover:text-white disabled:opacity-30 disabled:hover:text-stone-400 transition-colors"
                                  >
                                    <Redo2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                              <button
                                onClick={() => {
                                  if (pageRequestingChanges === res.pageNumber) {
                                    setPageRequestingChanges(null);
                                  } else {
                                    setPageRequestingChanges(res.pageNumber);
                                  }
                                }}
                                className={cn(
                                  "flex items-center gap-2 px-4 py-2 text-xs font-black uppercase tracking-widest rounded-full border transition-all",
                                  pageRequestingChanges === res.pageNumber
                                    ? "bg-indigo-500 text-white border-indigo-400"
                                    : "bg-white/5 hover:bg-white/10 text-stone-400 hover:text-white border-white/10"
                                )}
                              >
                                <Wand2 className="w-4 h-4" />
                                Ask AI
                              </button>
                              <button
                                onClick={() => {
                                  setEditingPage(res.pageNumber);
                                  // Markdown is the editable source; legacy pages fall back to their HTML
                                  setEditingHtml(res.markdown ?? res.htmlContent);
                                  setIsEditingModalOpen(true);
                                }}
                                className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-stone-400 hover:text-white text-xs font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                              >
                                <Edit3 className="w-4 h-4" />
                                {res.markdown !== undefined ? 'Edit Markdown' : 'Edit HTML'}
                              </button>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(renderPageHtml(res, conversionMode, { selfStyled: true }));
                                }}
                                className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-stone-400 hover:text-white text-xs font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                              >
                                <Copy className="w-4 h-4" />
                                Copy HTML
                              </button>
                            </div>
                          </div>

                          {(res.warnings?.length || res.diagrams.some(d => d.needsReview)) ? (
                            <div role="status" className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-5 py-4 space-y-2">
                              <div className="flex items-center gap-2 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                Check this page
                                {res.diagrams.some(d => d.needsReview) && (
                                  <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200">
                                    {res.diagrams.filter(d => d.needsReview).length} diagram{res.diagrams.filter(d => d.needsReview).length === 1 ? '' : 's'} need review
                                  </span>
                                )}
                              </div>
                              {res.warnings && res.warnings.length > 0 && (
                                <ul className="list-disc pl-5 text-xs text-amber-100/90 space-y-1">
                                  {res.warnings.map((w, wIdx) => <li key={wIdx}>{w}</li>)}
                                </ul>
                              )}
                            </div>
                          ) : null}

                          {pageRequestingChanges === res.pageNumber && (
                            <div className="animate-in fade-in slide-in-from-top-4 duration-300">
                              <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-[32px] p-8 mb-8">
                                <div className="flex items-center justify-between mb-6">
                                  <div className="flex items-center gap-3">
                                    <Wand2 className="w-5 h-5 text-indigo-500" />
                                    <h4 className="text-lg font-bold text-white">Refine Page {res.pageNumber}</h4>
                                  </div>
                                  <button
                                    onClick={() => setPageRequestingChanges(null)}
                                    className="text-stone-500 hover:text-white transition-colors"
                                  >
                                    <X className="w-5 h-5" />
                                  </button>
                                </div>
                                <RequestChangesSection
                                  isProcessing={isProcessing}
                                  totalPages={results.length}
                                  initialPage={res.pageNumber}
                                  compact={true}
                                  onApplyChanges={(request, pageNumber) => {
                                    handleApplyChanges(request, pageNumber);
                                    setPageRequestingChanges(null);
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="bg-white rounded-[40px] overflow-hidden text-black min-h-[1000px] shadow-[0_0_100px_rgba(0,0,0,0.5)]">
                            {viewMode === 'preview' ? (
                              <div className="p-16" ref={previewRef}>
                                <style>{getTemplateCss(stylingOptions)}</style>
                                <style>{`
                                .visual-desc {
                                  background-color: #f8f9fa !important;
                                  border-left: 4px solid #6c757d !important;
                                  padding: 1rem !important;
                                  margin: 1.5rem 0 !important;
                                  font-style: italic !important;
                                  color: #4a5568 !important;
                                }
                              `}</style>
                                {blocks ? (
                                  // Markdown pages: one clickable, editable element per top-level block (data-block = index)
                                  <div className="prose prose-stone max-w-none">
                                    {blocks.map(block => renderBlock(block, blocks.length))}
                                  </div>
                                ) : conversionMode === 'inline-diagrams' ? (
                                  // Render content with interactive diagram editors (model HTML sanitized first)
                                  splitByPlaceholders(sanitizeHtml(res.htmlContent)).map((part, idx) => {
                                    if (part.type === 'diagram') {
                                      return renderDiagram(part.id);
                                    }
                                    return <div key={idx} className="prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: sanitizeHtml(part.html) }} />;
                                  })
                                ) : (
                                  <div
                                    className="prose prose-stone max-w-none"
                                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(res.htmlContent) }}
                                  />
                                )}
                              </div>
                            ) : (
                              <div className="bg-stone-950 p-12 h-full min-h-[1000px] overflow-auto">
                                <pre className="text-emerald-500 text-base font-mono leading-relaxed">
                                  <code>{res.htmlContent}</code>
                                </pre>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
  );
};
