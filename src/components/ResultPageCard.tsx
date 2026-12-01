/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React from 'react';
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
import type { StylingOptions, PageResult, ConversionMode, ResultViewMode, StartConversionFn, ApplyChangesFn } from '../lib/types.ts';
import { DiagramEditor } from './DiagramEditor';
import { RequestChangesSection } from './RequestChangesSection';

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
}

/** Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) on a focused card, except while typing in a field. */
const isTypingTarget = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
};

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
  onRedo
}: ResultPageCardProps) => {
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
                              <div className="p-16">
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
                                {conversionMode === 'inline-diagrams' ? (
                                  // Render content with interactive diagram editors (model HTML sanitized first)
                                  splitByPlaceholders(sanitizeHtml(res.htmlContent)).map((part, idx) => {
                                    if (part.type === 'diagram') {
                                      const diagId = part.id;
                                      const diagram = res.diagrams.find(d => d.id === diagId);
                                      if (diagram) {
                                        return (
                                          <DiagramEditor
                                            key={diagId}
                                            diagram={diagram}
                                            pageNumber={res.pageNumber}
                                            pageMarkdown={res.markdown}
                                            onUpdate={(updates) => {
                                              setResults(prev => prev.map(p =>
                                                p.pageNumber === res.pageNumber
                                                  ? {
                                                    ...p,
                                                    diagrams: p.diagrams.map(d => d.id === diagId ? { ...d, ...updates } : d)
                                                  }
                                                  : p
                                              ));
                                            }}
                                          />
                                        );
                                      }
                                      return null;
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
