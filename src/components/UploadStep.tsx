/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useRef } from 'react';
import {
  Upload,
  FileText,
  CheckCircle2,
  FileUp,
  Wand2,
  BookOpen,
  ScrollText,
  HelpCircle,
  Layers,
  Sliders,
  Columns,
  Cpu,
  Zap,
  Sun,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { UPLOAD_ACCEPT } from '../lib/inputFiles.ts';
import type { ConversionMode, DetectionMode, LayoutFormat, SpeedPreset, CustomizeSubMode } from '../lib/types.ts';

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

export interface UploadStepProps {
  conversionMode: ConversionMode;
  setConversionMode: SetState<ConversionMode>;
  customizeSubMode: CustomizeSubMode;
  setCustomizeSubMode: SetState<CustomizeSubMode>;
  diagramDetectionMode: DetectionMode;
  setDiagramDetectionMode: SetState<DetectionMode>;
  noteLayoutFormat: LayoutFormat;
  setNoteLayoutFormat: SetState<LayoutFormat>;
  selectedModel: string;
  setSelectedModel: SetState<string>;
  speedPreset: SpeedPreset;
  setSpeedPreset: SetState<SpeedPreset>;
  setShowDocumentation: SetState<boolean>;
  /** One PDF, or one or more images (one page per image). */
  processFiles: (files: File[]) => Promise<void>;
  /** Clean up lighting / contrast of uploaded photos before conversion. */
  cleanupImages?: boolean;
  setCleanupImages?: (value: boolean) => void;
}

/** Upload screen: conversion mode, model / speed settings and the PDF / image drop zone. */
export const UploadStep = ({
  conversionMode,
  setConversionMode,
  customizeSubMode,
  setCustomizeSubMode,
  diagramDetectionMode,
  setDiagramDetectionMode,
  noteLayoutFormat,
  setNoteLayoutFormat,
  selectedModel,
  setSelectedModel,
  speedPreset,
  setSpeedPreset,
  setShowDocumentation,
  processFiles,
  cleanupImages,
  setCleanupImages
}: UploadStepProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
            <>
              <div className="flex flex-col items-center gap-8 mb-12">
                <div className="flex flex-col items-center gap-6 w-full">
                  {/* Category Tabs: In-line Diagrams vs Notes-Html */}
                  <div className="flex bg-white/5 p-1.5 rounded-2xl border border-white/10 shadow-lg">
                    <button
                      onClick={() => {
                        setCustomizeSubMode('inline');
                        setConversionMode('inline-diagrams');
                      }}
                      className={cn(
                        "px-8 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2",
                        customizeSubMode === 'inline'
                          ? "bg-white text-black shadow-lg"
                          : "text-stone-400 hover:text-stone-200"
                      )}
                    >
                      <Layers className="w-4 h-4" />
                      In-line Diagrams
                    </button>
                    <button
                      onClick={() => {
                        setCustomizeSubMode('notes');
                        if (conversionMode === 'inline-diagrams') {
                          setConversionMode('transcription');
                        }
                      }}
                      className={cn(
                        "px-8 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2",
                        customizeSubMode === 'notes'
                          ? "bg-white text-black shadow-lg"
                          : "text-stone-400 hover:text-stone-200"
                      )}
                    >
                      <FileText className="w-4 h-4" />
                      Notes-Html
                    </button>
                  </div>

                  {/* Sub-mode Options */}
                  <div className="flex flex-wrap justify-center gap-4">
                    {customizeSubMode === 'inline' ? (
                      <>
                        <button
                          onClick={() => {
                            setConversionMode('inline-diagrams');
                            setDiagramDetectionMode('auto');
                          }}
                          className={cn(
                            "px-8 py-3 rounded-2xl text-xs font-bold uppercase tracking-widest transition-all border-2 flex items-center gap-2",
                            conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto'
                              ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_20px_rgba(52,211,153,0.15)]"
                              : "bg-white/5 text-stone-400 border-white/10 hover:bg-white/10 hover:border-white/20"
                          )}
                        >
                          {(conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto') && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          <Wand2 className="w-4 h-4" />
                          Auto Detection
                        </button>
                        <button
                          onClick={() => {
                            setConversionMode('inline-diagrams');
                            setDiagramDetectionMode('manual');
                          }}
                          className={cn(
                            "px-8 py-3 rounded-2xl text-xs font-bold uppercase tracking-widest transition-all border-2 flex items-center gap-2",
                            conversionMode === 'inline-diagrams' && diagramDetectionMode === 'manual'
                              ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_20px_rgba(52,211,153,0.15)]"
                              : "bg-white/5 text-stone-400 border-white/10 hover:bg-white/10 hover:border-white/20"
                          )}
                        >
                          {(conversionMode === 'inline-diagrams' && diagramDetectionMode === 'manual') && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          <Sliders className="w-4 h-4" />
                          Manual Selection
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            setConversionMode('transcription');
                          }}
                          className={cn(
                            "px-8 py-3 rounded-2xl text-xs font-bold uppercase tracking-widest transition-all border-2 flex items-center gap-2",
                            conversionMode === 'transcription'
                              ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_20px_rgba(52,211,153,0.15)]"
                              : "bg-white/5 text-stone-400 border-white/10 hover:bg-white/10 hover:border-white/20"
                          )}
                        >
                          {conversionMode === 'transcription' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          <BookOpen className="w-4 h-4" />
                          Page by Page
                        </button>
                        <button
                          onClick={() => {
                            setConversionMode('side-by-side');
                          }}
                          className={cn(
                            "px-8 py-3 rounded-2xl text-xs font-bold uppercase tracking-widest transition-all border-2 flex items-center gap-2",
                            conversionMode === 'side-by-side'
                              ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_20px_rgba(52,211,153,0.15)]"
                              : "bg-white/5 text-stone-400 border-white/10 hover:bg-white/10 hover:border-white/20"
                          )}
                        >
                          {conversionMode === 'side-by-side' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          <Columns className="w-4 h-4" />
                          Side by Side
                        </button>
                      </>
                    )}
                  </div>

                  {/* Output Layout Format */}
                  <div className="flex items-center gap-3 bg-white/[0.03] px-4 py-2 rounded-2xl border border-white/10">
                    <span className="text-[11px] font-bold text-stone-400 uppercase tracking-widest">Layout:</span>
                    <button
                      onClick={() => setNoteLayoutFormat('continuous')}
                      className={cn(
                        "flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all",
                        noteLayoutFormat === 'continuous'
                          ? "bg-emerald-400 text-black shadow-md"
                          : "text-stone-400 hover:text-stone-200"
                      )}
                    >
                      <ScrollText className="w-3.5 h-3.5" />
                      Continuous Notes
                    </button>
                    <button
                      onClick={() => setNoteLayoutFormat('paginated')}
                      className={cn(
                        "flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all",
                        noteLayoutFormat === 'paginated'
                          ? "bg-emerald-400 text-black shadow-md"
                          : "text-stone-400 hover:text-stone-200"
                      )}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Paginated
                    </button>
                  </div>

                  {/* AI Model Selector */}
                  <div className="flex flex-col items-center gap-3 w-full max-w-2xl mt-1">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-emerald-400" />
                      <span className="text-[11px] font-black uppercase tracking-[0.2em] text-stone-300">
                        Choose Model Before Starting
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
                      <button
                        type="button"
                        onClick={() => setSelectedModel('gemini-3.1-flash-lite')}
                        className={cn(
                          "flex flex-col items-start p-4 rounded-2xl transition-all border text-left cursor-pointer",
                          selectedModel === 'gemini-3.1-flash-lite'
                            ? "bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_20px_rgba(52,211,153,0.15)] ring-1 ring-emerald-400/30"
                            : "bg-white/5 border-white/10 text-stone-400 hover:text-stone-200 hover:bg-white/[0.08]"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs text-white">3.1 Flash Lite</span>
                          {selectedModel === 'gemini-3.1-flash-lite' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Fastest • Recommended</span>
                        <p className="text-[10px] text-stone-400 mt-1 leading-snug">
                          High speed, high throughput, and optimal for clean lecture notes.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedModel('gemini-3.8-flash')}
                        className={cn(
                          "flex flex-col items-start p-4 rounded-2xl transition-all border text-left cursor-pointer",
                          selectedModel === 'gemini-3.8-flash'
                            ? "bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_20px_rgba(52,211,153,0.15)] ring-1 ring-emerald-400/30"
                            : "bg-white/5 border-white/10 text-stone-400 hover:text-stone-200 hover:bg-white/[0.08]"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs text-white">3.8 Flash</span>
                          {selectedModel === 'gemini-3.8-flash' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Balanced Precision</span>
                        <p className="text-[10px] text-stone-400 mt-1 leading-snug">
                          Enhanced vision &amp; multimodal reasoning for intricate handwriting.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedModel('gemini-3.8-pro')}
                        className={cn(
                          "flex flex-col items-start p-4 rounded-2xl transition-all border text-left cursor-pointer",
                          selectedModel === 'gemini-3.8-pro'
                            ? "bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_20px_rgba(52,211,153,0.15)] ring-1 ring-emerald-400/30"
                            : "bg-white/5 border-white/10 text-stone-400 hover:text-stone-200 hover:bg-white/[0.08]"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs text-white">3.8 Pro</span>
                          {selectedModel === 'gemini-3.8-pro' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">In-Depth Reasoning</span>
                        <p className="text-[10px] text-stone-400 mt-1 leading-snug">
                          Complex mathematical proofs, dense STEM notation &amp; layout.
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Transcription Speed Preset Selector */}
                  <div className="flex flex-col items-center gap-2.5 w-full max-w-2xl mt-1">
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-amber-400 fill-amber-400" />
                      <span className="text-[11px] font-black uppercase tracking-[0.2em] text-stone-300">
                        Transcription Speed Preset
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                      <button
                        type="button"
                        onClick={() => setSpeedPreset('turbo')}
                        className={cn(
                          "flex flex-col items-start p-4 rounded-2xl transition-all border text-left cursor-pointer",
                          speedPreset === 'turbo'
                            ? "bg-amber-500/15 border-amber-400/60 shadow-[0_0_20px_rgba(251,191,36,0.15)] ring-1 ring-amber-400/30"
                            : "bg-white/5 border-white/10 text-stone-400 hover:text-stone-200 hover:bg-white/[0.08]"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs text-white flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                            Turbo Mode (Fast Streaming)
                          </span>
                          {speedPreset === 'turbo' && <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">3–4x Faster • Single-Pass</span>
                        <p className="text-[10px] text-stone-400 mt-1 leading-snug">
                          Real-time token streaming with single-pass WCAG AA generation and higher concurrency.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSpeedPreset('quality')}
                        className={cn(
                          "flex flex-col items-start p-4 rounded-2xl transition-all border text-left cursor-pointer",
                          speedPreset === 'quality'
                            ? "bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_20px_rgba(52,211,153,0.15)] ring-1 ring-emerald-400/30"
                            : "bg-white/5 border-white/10 text-stone-400 hover:text-stone-200 hover:bg-white/[0.08]"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-bold text-xs text-white flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            Quality Mode (Dual-Pass)
                          </span>
                          {speedPreset === 'quality' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Dual-Pass • Deep Audit</span>
                        <p className="text-[10px] text-stone-400 mt-1 leading-snug">
                          Initial streaming transcription followed by a second-pass accessibility validation check.
                        </p>
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-stone-400 text-sm font-medium text-center max-w-lg leading-relaxed">
                  {conversionMode === 'transcription'
                    ? "Strictly transcribes every word, formula, and symbol exactly as written in your notes, page by page, with full MathJax LaTeX precision and WCAG 2.2 AA accessibility."
                    : conversionMode === 'side-by-side'
                      ? "Creates a two-column responsive layout with the original handwritten notes on the left and the accessible transcription on the right."
                      : diagramDetectionMode === 'auto'
                        ? "Uses AI vision to automatically extract full diagrams and graphs, placing them contextually inline with generated screen-reader descriptions."
                        : "Manually mark bounding boxes for diagrams on each page to crop and place inline with full screen-reader descriptions."}
                </p>

                <button
                  onClick={() => setShowDocumentation(true)}
                  className="text-emerald-400 hover:text-emerald-300 text-xs font-black uppercase tracking-widest flex items-center gap-2 transition-colors mt-1"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  How it works &amp; Best Practices
                </button>
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Upload a PDF or images of lecture notes"
                aria-describedby="upload-desc"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const files = Array.from(e.dataTransfer.files || []) as File[];
                  if (files.length > 0) processFiles(files);
                }}
                className="group relative border-2 border-dashed border-white/10 hover:border-emerald-500/50 bg-white/5 rounded-[40px] p-16 flex flex-col items-center justify-center cursor-pointer transition-all hover:bg-white/[0.07]"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept={UPLOAD_ACCEPT}
                  multiple
                  aria-hidden="true"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []) as File[];
                    // Allow choosing the same file(s) again later
                    e.target.value = '';
                    if (files.length > 0) processFiles(files);
                  }}
                />
                <div className="w-24 h-24 bg-white/5 rounded-full flex items-center justify-center mb-8 group-hover:scale-110 transition-transform duration-500 border border-white/10">
                  <FileUp className="w-10 h-10 text-emerald-500" />
                </div>
                <h3 className="text-2xl font-bold mb-2">Drop/Upload pdf or images here</h3>
                <p id="upload-desc" className="text-stone-500 text-center text-sm font-medium">
                  One PDF, or photos / scans (PNG, JPEG, WebP, GIF, BMP), one page per image. Max 20 pages for best results.
                </p>
              </div>
              {setCleanupImages && (
                <label className="flex items-center justify-center gap-3 text-xs text-stone-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(cleanupImages)}
                    onChange={(e) => setCleanupImages(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Clean up lighting and contrast of uploaded photos (no AI, runs in your browser)</span>
                </label>
              )}
              <p className="text-stone-400 text-xl leading-relaxed font-medium text-center max-w-2xl mx-auto">
                Transform your handwritten lectures into semantic, WCAG-compliant HTML with MathJax precision.
              </p>
            </>
  );
};
