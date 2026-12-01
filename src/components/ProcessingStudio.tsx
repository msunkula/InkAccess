/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React from 'react';
import {
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Cpu,
  Zap,
  Clock,
  Activity,
  Split,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import type { PagePreview, PageResult, SpeedPreset, AppStep, ProcessingPhase, StreamTab, StartConversionFn } from '../lib/types.ts';
import { LiveStreamingPreview } from './LiveStreamingPreview';

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

export interface ProcessingStudioProps {
  isProcessing: boolean;
  processingPhase: ProcessingPhase;
  setStep: SetState<AppStep>;
  previews: PagePreview[];
  progress: { current: number; total: number };
  results: PageResult[];
  error: string | null;
  setError: SetState<string | null>;
  selectedModel: string;
  setSelectedModel: SetState<string>;
  speedPreset: SpeedPreset;
  streamingTexts: Record<number, string>;
  activeStreamingPage: number;
  setActiveStreamingPage: SetState<number>;
  elapsedSeconds: number;
  processingStreamTab: StreamTab;
  setProcessingStreamTab: SetState<StreamTab>;
  renderStopButton: (label?: string) => React.ReactNode;
  renderWaitNotice: () => React.ReactNode;
  startConversion: StartConversionFn;
}

/** Processing screen: progress, live streaming preview per page and the error panel actions. */
export const ProcessingStudio = ({
  isProcessing,
  processingPhase,
  setStep,
  previews,
  progress,
  results,
  error,
  setError,
  selectedModel,
  setSelectedModel,
  speedPreset,
  streamingTexts,
  activeStreamingPage,
  setActiveStreamingPage,
  elapsedSeconds,
  processingStreamTab,
  setProcessingStreamTab,
  renderStopButton,
  renderWaitNotice,
  startConversion
}: ProcessingStudioProps) => (
            <div className="space-y-6" aria-live="polite">
              {processingPhase === 'reading' && previews.length === 0 ? (
                <div className="bg-white/5 rounded-[40px] p-16 flex flex-col items-center justify-center border border-white/10 text-center">
                  <div className="relative w-28 h-28 mb-6">
                    <Loader2 className="w-28 h-28 text-emerald-500 animate-spin" aria-hidden="true" />
                    <div className="absolute inset-0 flex items-center justify-center text-lg font-black text-white">
                      {progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%
                    </div>
                  </div>
                  <h3 className="text-2xl font-bold mb-2">Reading & Rendering PDF Pages...</h3>
                  <p className="text-stone-400 font-medium text-sm">
                    {progress.total > 0 ? `Rasterizing Page ${progress.current} of ${progress.total}` : 'Parsing PDF document structure...'}
                  </p>
                </div>
              ) : (
                <div className="bg-white/5 rounded-[36px] p-6 lg:p-8 border border-white/10 space-y-6 backdrop-blur-xl">
                  {/* Studio Top Control & Metrics Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
                    <div className="flex items-center gap-3 flex-wrap">
                      <div className={cn(
                        "flex items-center gap-2 px-3.5 py-1.5 rounded-full border",
                        error
                          ? "bg-red-500/10 border-red-500/30 text-red-300"
                          : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                      )}>
                        <span className={cn(
                          "w-2 h-2 rounded-full",
                          error ? "bg-red-400" : "bg-emerald-400 animate-ping"
                        )} />
                        <span className="text-xs font-black uppercase tracking-wider">
                          {error ? 'Pipeline Paused' : 'Live Transcription Studio'}
                        </span>
                      </div>

                      <div className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-wider border",
                        speedPreset === 'turbo'
                          ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                          : "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                      )}>
                        <Zap className="w-3.5 h-3.5 fill-current" />
                        {speedPreset === 'turbo' ? '⚡ Turbo Mode (Fast Streaming)' : '🎯 Quality Mode (Dual-Pass)'}
                      </div>

                      <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full text-xs font-bold text-stone-300">
                        <Cpu className="w-3.5 h-3.5 text-stone-400" />
                        {selectedModel === 'gemini-3.1-flash-lite' ? '3.1 Flash Lite' : selectedModel === 'gemini-3.8-flash' ? '3.8 Flash' : '3.8 Pro'}
                      </div>
                    </div>

                    <div className="flex items-center gap-6 flex-wrap">
                      {renderWaitNotice()}
                      {isProcessing && renderStopButton()}
                      <div className="flex items-center gap-2 text-stone-300 bg-black/40 px-3.5 py-1.5 rounded-full border border-white/10">
                        <Clock className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-xs font-mono font-bold">
                          {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}s
                        </span>
                      </div>

                      <div className="text-right">
                        <div className="text-xs font-black uppercase tracking-wider text-stone-300">
                          Page {progress.current} of {progress.total || previews.length}
                        </div>
                        <div className="text-[10px] text-stone-500 font-bold">
                          {progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}% Complete
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Progress Line */}
                  <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className={cn(
                        "h-full transition-all duration-300 ease-out",
                        error ? "bg-red-500" : processingPhase === 'cleaning' ? "bg-amber-400" : "bg-emerald-400"
                      )}
                      style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 5}%` }}
                    />
                  </div>

                  {/* Multi-Page Navigation Strip */}
                  {previews.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1 scrollbar-thin">
                      <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 mr-2 shrink-0">
                        Pages:
                      </span>
                      {previews.map((p) => {
                        const pageResult = results.find(r => r.pageNumber === p.pageNumber);
                        const isDone = pageResult?.status === 'ok';
                        const isFailed = Boolean(pageResult) && !isDone;
                        const isStreaming = Boolean(streamingTexts[p.pageNumber]) && !pageResult;
                        const isSelected = p.pageNumber === activeStreamingPage;

                        return (
                          <button
                            key={p.pageNumber}
                            type="button"
                            onClick={() => setActiveStreamingPage(p.pageNumber)}
                            aria-label={`Page ${p.pageNumber}${isDone ? ', done' : isFailed ? (pageResult?.status === 'cancelled' ? ', cancelled' : ', failed') : isStreaming ? ', streaming' : ', queued'}`}
                            className={cn(
                              "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap border cursor-pointer",
                              isSelected
                                ? "bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.2)] ring-1 ring-emerald-400/40"
                                : isDone
                                  ? "bg-white/5 border-emerald-500/30 text-stone-300 hover:bg-white/10"
                                  : isFailed
                                    ? "bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20"
                                    : isStreaming
                                      ? "bg-amber-500/10 border-amber-400/40 text-amber-300 animate-pulse"
                                      : "bg-white/[0.03] border-white/10 text-stone-500 hover:text-stone-300"
                            )}
                          >
                            <span>Page {p.pageNumber}</span>
                            {isDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                            {isFailed && <AlertCircle className="w-3.5 h-3.5 text-red-400" />}
                            {isStreaming && <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />}
                            {!pageResult && !isStreaming && <Clock className="w-3.5 h-3.5 text-stone-600" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Split-Screen Comparison Body */}
                  {(() => {
                    const activePreview = previews.find(p => p.pageNumber === activeStreamingPage) || previews[0];
                    const activePageNum = activePreview?.pageNumber || 1;
                    const pageText = streamingTexts[activePageNum] || '';
                    const isPageDone = results.some(r => r.pageNumber === activePageNum && r.status === 'ok');

                    return (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full items-stretch">
                        {/* Left: Original Scanned Note */}
                        <div className="bg-black/50 border border-white/10 rounded-3xl p-5 flex flex-col h-full min-h-[520px]">
                          <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
                            <div className="flex items-center gap-2">
                              <Split className="w-4 h-4 text-emerald-400" />
                              <span className="text-xs font-black uppercase tracking-wider text-stone-200">
                                Original Handwritten Note (Page {activePageNum})
                              </span>
                            </div>
                            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest bg-white/5 px-2.5 py-1 rounded-full border border-white/5">
                              Input Document
                            </span>
                          </div>
                          <div className="flex-1 flex items-center justify-center overflow-auto max-h-[620px] rounded-2xl bg-black/60 p-3 border border-white/5">
                            {activePreview ? (
                              <img
                                src={activePreview.imageBase64}
                                alt={`Original Page ${activePageNum}`}
                                className="max-h-[580px] w-auto max-w-full object-contain rounded-xl shadow-2xl"
                              />
                            ) : (
                              <div className="text-stone-500 text-xs">No preview available</div>
                            )}
                          </div>
                        </div>

                        {/* Right: Live AI Transcription Stream & Rendered Math */}
                        <div className="bg-black/50 border border-white/10 rounded-3xl p-5 flex flex-col h-full min-h-[520px]">
                          <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
                            <div className="flex items-center gap-2.5">
                              <Activity className={cn("w-4 h-4", isPageDone ? "text-emerald-400" : error ? "text-red-400" : "text-amber-400 animate-pulse")} />
                              <span className="text-xs font-black uppercase tracking-wider text-stone-200">
                                Live AI Transcription
                              </span>
                              {isPageDone ? (
                                <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-md border border-emerald-500/30 flex items-center gap-1">
                                  <CheckCircle2 className="w-2.5 h-2.5" /> Completed
                                </span>
                              ) : error ? (
                                <span className="text-[10px] font-black uppercase tracking-wider bg-red-500/20 text-red-400 px-2 py-0.5 rounded-md border border-red-500/30 flex items-center gap-1">
                                  <AlertCircle className="w-2.5 h-2.5" /> Attention Needed
                                </span>
                              ) : pageText ? (
                                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded-md border border-amber-500/30 flex items-center gap-1">
                                  <Zap className="w-2.5 h-2.5 fill-amber-400" /> Streaming Live
                                </span>
                              ) : (
                                <span className="text-[10px] font-black uppercase tracking-wider bg-white/5 text-stone-500 px-2 py-0.5 rounded-md border border-white/10">
                                  Queued
                                </span>
                              )}
                            </div>

                            {/* Stream View Mode Tabs */}
                            <div className="flex items-center gap-1 bg-white/5 p-1 rounded-xl border border-white/10">
                              <button
                                type="button"
                                onClick={() => setProcessingStreamTab('rendered')}
                                className={cn(
                                  "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer",
                                  processingStreamTab === 'rendered'
                                    ? "bg-emerald-400 text-black shadow-sm font-black"
                                    : "text-stone-400 hover:text-white"
                                )}
                              >
                                Rendered Math
                              </button>
                              <button
                                type="button"
                                onClick={() => setProcessingStreamTab('raw')}
                                className={cn(
                                  "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer",
                                  processingStreamTab === 'raw'
                                    ? "bg-emerald-400 text-black shadow-sm font-black"
                                    : "text-stone-400 hover:text-white"
                                )}
                              >
                                Raw Markdown
                              </button>
                            </div>
                          </div>

                          <div className="flex-1 overflow-auto max-h-[620px] rounded-2xl bg-black/60 p-5 border border-white/5">
                            {pageText ? (
                              processingStreamTab === 'rendered' ? (
                                <LiveStreamingPreview
                                  markdown={pageText}
                                  isComplete={isPageDone}
                                />
                              ) : (
                                <pre className="font-mono text-xs text-emerald-300/90 whitespace-pre-wrap break-all leading-relaxed">
                                  {pageText}
                                  {!isPageDone && (
                                    <span className="inline-block w-2 h-3.5 bg-emerald-400 animate-pulse ml-0.5" />
                                  )}
                                </pre>
                              )
                            ) : error ? (
                              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-stone-200 space-y-4 my-auto bg-red-500/10 rounded-2xl border border-red-500/20">
                                <div className="w-12 h-12 rounded-full bg-red-500/20 flex items-center justify-center text-red-400 shrink-0">
                                  <AlertCircle className="w-6 h-6" />
                                </div>
                                <div className="space-y-1.5 max-w-md">
                                  <h4 className="text-sm font-black uppercase tracking-wider text-red-400">
                                    {error.includes('Quota') ? 'Daily Quota Limit Reached' : 'Transcription Stopped'}
                                  </h4>
                                  <p className="text-xs text-stone-300 leading-relaxed font-medium">
                                    {error}
                                  </p>
                                </div>
                                <div className="flex flex-col sm:flex-row items-center gap-3 pt-2 flex-wrap justify-center">
                                  {selectedModel !== 'gemini-3.1-flash-lite' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedModel('gemini-3.1-flash-lite');
                                        setError(null);
                                        startConversion();
                                      }}
                                      className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-black px-5 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-emerald-500/20 cursor-pointer"
                                    >
                                      <Zap className="w-3.5 h-3.5 fill-black" />
                                      Switch to 3.1 Flash Lite & Run
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setError(null);
                                      startConversion();
                                    }}
                                    className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer border border-white/10"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Retry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setError(null);
                                      setStep('upload');
                                    }}
                                    className="text-stone-400 hover:text-stone-200 text-xs font-bold uppercase tracking-wider transition-colors px-2 py-1 cursor-pointer"
                                  >
                                    Back to Upload
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="h-full flex flex-col items-center justify-center text-center p-8 text-stone-500 space-y-3 my-auto">
                                <Loader2 className="w-8 h-8 animate-spin text-stone-600" />
                                <p className="text-sm font-medium">
                                  Waiting for processing pipeline to begin Page {activePageNum}...
                                </p>
                                <p className="text-xs text-stone-600 max-w-xs">
                                  {speedPreset === 'turbo'
                                    ? 'Running high-concurrency single-pass worker pool.'
                                    : 'Processing pages through dual-pass accessibility audit pipeline.'}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Footnote / Speed optimization info */}
                  <div className="flex items-center justify-between text-[11px] text-stone-500 px-2 pt-2 border-t border-white/5">
                    <span className="flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      {speedPreset === 'turbo'
                        ? 'Turbo Mode active: Single-pass WCAG AA generation, MathJax latex preservation, 3 concurrent pages.'
                        : 'Quality Mode active: Dual-pass verification with post-transcription accessibility remediation.'}
                    </span>
                    <span>
                      MathJax rendered via LaTeX formulas \\( inline \\) and \\[ display \\]
                    </span>
                  </div>
                </div>
              )}
            </div>
);
