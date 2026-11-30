/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useState, useRef, useEffect } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  Upload,
  FileText,
  Download,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileUp,
  ExternalLink,
  Eye,
  Code,
  Eraser,
  Maximize2,
  Minimize2,
  Type,
  Trash2,
  Undo2,
  Redo2,
  RotateCcw,
  Star,
  MessageSquare,
  Send,
  ThumbsUp,
  ThumbsDown,
  Circle,
  Wand2,
  RefreshCw,
  Edit3,
  Copy,
  X,
  Sigma,
  BookOpen,
  ScrollText,
  Accessibility,
  Image as ImageIcon,
  HelpCircle,
  AlertTriangle,
  Layers,
  Sliders,
  Columns,
  Cpu,
  Sparkles,
  Zap,
  Clock,
  Activity,
  Split,
  ChevronRight,
  Square
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  abortableDelay,
  classifyError,
  extractRetryDelaySeconds,
  generateContentWithRetry,
  isAbortError,
  setDefaultModel,
  streamContentWithReader,
  type RequestOptions,
} from './lib/gemini.ts';
import { escapeAttr, escapeHtml } from './lib/html.ts';
import { sanitizeHtml } from './lib/sanitize.ts';
import { isLooping, trimRepetition } from './lib/repetition.ts';
import {
  DEFAULT_DIAGRAM_ALT,
  reconcilePlaceholders,
  renderDiagramHtml,
  replaceDiagramPlaceholders,
  splitByPlaceholders,
} from './lib/diagrams.ts';

declare global {
  interface Window {
    MathJax: any;
  }
}

// Initialize PDF.js worker using public static asset with CDN fallback
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  } catch (e) {
    console.error('Failed to set PDF.js worker path:', e);
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
  }
}

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Abortable pause; resolves normally when no signal is given.
const delay = (ms: number, signal?: AbortSignal) => abortableDelay(ms, signal);

// Human-friendly duration for retry hints, e.g. 42 -> "42s", 3725 -> "1h 2m 5s".
const formatDurationSeconds = (seconds: number): string => {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

const formatErrorMessage = (err: any, defaultMsg: string): string => {
  const errStr = String(err?.message || err?.status || err || '');
  const kind = classifyError(err);
  if (kind === 'aborted') {
    return 'Cancelled by user.';
  }
  const status: number | undefined = typeof err?.status === 'number' ? err.status : undefined;
  if (kind === 'daily-quota' || status === 429 || errStr.includes('RESOURCE_EXHAUSTED')) {
    const isDailyLimit = kind === 'daily-quota';

    // Prefer the structured retry delay; fall back to text like "retry in 10h26m19.805562484s"
    const retrySeconds: number | undefined =
      typeof err?.retryDelaySeconds === 'number' ? err.retryDelaySeconds : extractRetryDelaySeconds({ message: errStr });
    const retryTime = retrySeconds !== undefined ? ` Please retry in ${formatDurationSeconds(retrySeconds)}.` : '';

    let modelName = 'selected AI model';
    if (errStr.includes('gemini-3.8-flash')) modelName = 'Gemini 3.8 Flash';
    else if (errStr.includes('gemini-3.8-pro')) modelName = 'Gemini 3.8 Pro';
    else if (errStr.includes('gemini-3.1-flash-lite')) modelName = 'Gemini 3.1 Flash Lite';

    if (isDailyLimit) {
      return `Daily Quota Exceeded for ${modelName} (Free Tier limit reached).${retryTime} Please wait for the daily quota reset or switch to Gemini 3.1 Flash Lite.`;
    }
    return `Gemini API Rate Limit reached (429).${retryTime} Please wait a moment before retrying, or switch to Gemini 3.1 Flash Lite.`;
  }
  if ((status !== undefined && status >= 500) || /Overloaded|warming up|high demand|UNAVAILABLE/i.test(errStr)) {
    return 'Gemini AI service is currently experiencing high demand or warming up. Please wait a moment and try again.';
  }
  if (errStr.includes('API key is not configured')) {
    return 'Gemini API key is not configured on the server.';
  }
  if (err?.message && !err.message.includes('<!doctype') && !err.message.includes('<html')) {
    return err.message;
  }
  return defaultMsg;
};

const safeJsonParse = <T,>(text: string | undefined | null, fallback: T): T => {
  if (!text || typeof text !== 'string') return fallback;
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]);
      } catch { }
    }
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]);
      } catch { }
    }
    return fallback;
  }
};

// Retry/stream helpers live in ./lib/gemini.ts (status-code aware, abortable, unit tested).
export const setActiveSelectedModel = (model: string) => {
  setDefaultModel(model);
};

interface StylingOptions {
  primaryColor: string;
  fontFamily: string;
  contentMaxWidth: string;
  lineHeight: string;
  fontSize: string;
}

interface AccessibilityIssue {
  type: 'error' | 'warning';
  message: string;
}

interface DiagramData {
  id: string;
  originalBase64: string;
  editedBase64: string;
  alt: string;
  width: number; // percentage 0-100
  title?: string; // short title suggested by "Refine with AI"
  needsReview?: boolean; // true when the model omitted this diagram and it was placed automatically
}

interface ManualSelection {
  id: string;
  points: { x: number; y: number }[]; // Normalized 0-1000
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number }; // Normalized 0-1000
  alt?: string;
}

interface PagePreview {
  pageNumber: number;
  imageBase64: string;
  width: number;
  height: number;
}

type PageStatus = 'ok' | 'error' | 'cancelled';

interface PageResult {
  pageNumber: number;
  imageBase64: string;
  htmlContent: string;
  accessibilityIssues: AccessibilityIssue[];
  diagrams: DiagramData[];
  status: PageStatus; // 'error' / 'cancelled' pages have no usable htmlContent
  error?: string; // user-facing reason when status !== 'ok'
  warnings?: string[]; // non-fatal problems worth reviewing (trimmed loop, failed re-run, ...)
}

const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn("animate-pulse bg-white/5 rounded-2xl", className)} />
);

const Documentation = ({ onClose }: { onClose: () => void }) => {
  return (
    <div className="fixed inset-0 z-[100] bg-stone-900/95 backdrop-blur-xl flex flex-col">
      <div className="flex items-center justify-between p-6 border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center border border-emerald-500/20">
            <BookOpen className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">InkAccess Documentation</h2>
            <p className="text-xs text-stone-500">v2.5.0 • Learn how to create accessible lecture notes</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-3 hover:bg-white/10 rounded-full transition-colors text-stone-400 hover:text-white"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-12">
        <div className="max-w-4xl mx-auto space-y-16">
          {/* Introduction */}
          <section className="space-y-6">
            <h3 className="text-3xl font-bold text-white tracking-tight">Welcome to InkAccess v2.5.0</h3>
            <p className="text-stone-400 text-lg leading-relaxed">
              InkAccess is a specialized tool designed for students and educators to transform handwritten lecture notes into semantic, WCAG 2.2 Level AA compliant HTML documents. It uses advanced high-precision AI to recognize handwriting, complex mathematical formulas (MathJax), and diagrams without messy boxes.
            </p>
            <div className="p-4 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl">
              <p className="text-indigo-400 text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                High-Accuracy Engine & Clean Unboxed Template
              </p>
              <p className="text-indigo-300/80 text-xs mt-1">
                The transcription engine enforces consistent <code>&lt;h4&gt;</code> topic structures throughout all pages, ensuring natural text flow without cluttered colored boxes or card containers.
              </p>
            </div>
          </section>

          {/* Core Features */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center border border-indigo-500/20">
                <Wand2 className="w-6 h-6 text-indigo-500" />
              </div>
              <h4 className="text-xl font-bold">AI Transcription</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Automatically converts handwriting into clean text while preserving academic structure like definitions, theorems, and examples.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center border border-emerald-500/20">
                <Sigma className="w-6 h-6 text-emerald-500" />
              </div>
              <h4 className="text-xl font-bold">MathJax Support</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Recognizes complex LaTeX-style math formulas and renders them using MathJax for perfect accessibility and visual quality.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-amber-500/10 rounded-2xl flex items-center justify-center border border-amber-500/20">
                <ImageIcon className="w-6 h-6 text-amber-500" />
              </div>
              <h4 className="text-xl font-bold">Diagram Extraction</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Extracts diagrams from your notes and generates detailed AI-powered visual descriptions for screen readers.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-purple-500/10 rounded-2xl flex items-center justify-center border border-purple-500/20">
                <Accessibility className="w-6 h-6 text-purple-500" />
              </div>
              <h4 className="text-xl font-bold">WCAG Compliance</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Every document undergoes an automated accessibility audit to ensure it meets modern web standards.
              </p>
            </div>
          </div>

          {/* Detailed Mode Breakdown */}
          <section className="space-y-12">
            <h3 className="text-2xl font-bold text-white">Conversion Modes & Formats</h3>

            <div className="grid grid-cols-1 gap-12">
              <div className="space-y-6">
                <p className="text-stone-400 text-sm leading-relaxed">
                  InkAccess uses advanced AI multimodal reasoning with full WCAG 2.2 Level AA accessibility auditing to transcribe handwritten notes, mathematical expressions, and visual diagrams with highest fidelity.
                </p>

                <div className="space-y-8 mt-6">
                  {/* Category 1: In-line Diagrams */}
                  <div className="space-y-4">
                    <h5 className="text-xs font-black uppercase tracking-widest text-stone-500 border-b border-white/5 pb-2">Category: In-line Diagrams</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Wand2 className="w-4 h-4 text-emerald-400" />
                          <h6 className="font-bold text-white">Auto Detection</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          Uses AI vision to identify standalone graphs, geometry, and plots. Strictly filters out margin notes, callout arrows, underlines, and teacher marks so only true visual figures are extracted, while annotations and remarks flow naturally as clean inline transcribed text.
                          <br /><br />
                          <span className="text-emerald-400/80">Best for:</span> Standard diagrams and clean lecture notes.
                        </p>
                      </div>
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Edit3 className="w-4 h-4 text-indigo-400" />
                          <h6 className="font-bold text-white">Manual Selection</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          Gives you full control. You draw boxes around the diagrams you want to extract. This ensures that only the relevant parts are captured and prevents AI from misidentifying text as diagrams.
                          <br /><br />
                          <span className="text-indigo-400/80">Best for:</span> Complex, dense, or overlapping notes where AI might struggle.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Category 2: Notes-Html */}
                  <div className="space-y-4">
                    <h5 className="text-xs font-black uppercase tracking-widest text-stone-500 border-b border-white/5 pb-2">Category: Notes-Html</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-amber-400" />
                          <h6 className="font-bold text-white">Page by Page</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          A linear, accessible flow. Each page of your original notes is displayed, followed immediately by its full HTML conversion.
                          <br /><br />
                          <span className="text-amber-400/80">Best for:</span> Screen readers and mobile reading where a single column is preferred.
                        </p>
                      </div>
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Code className="w-4 h-4 text-purple-400" />
                          <h6 className="font-bold text-white">Side by Side</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          A professional verification layout. Displays the original notes and the converted HTML in a split-view.
                          <br /><br />
                          <span className="text-purple-400/80">Best for:</span> Cross-referencing formulas and ensuring that the AI captured every detail correctly.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Tips for Best Results */}
          <section className="bg-emerald-500/5 border border-emerald-500/10 p-12 rounded-[48px] space-y-8">
            <h3 className="text-2xl font-bold text-emerald-400">Tips for Best Results</h3>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Use high-contrast ink (black or dark blue) on white paper.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Ensure the scan or photo is well-lit and not blurry.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Keep formulas on their own lines for better recognition.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                For complex diagrams, use "Manual Selection" in Customize mode.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Avoid overlapping text and diagrams if possible.
              </li>
            </ul>
          </section>

          <footer className="py-12 text-center border-t border-white/10">
            <p className="text-stone-500 text-xs font-black uppercase tracking-[0.3em]">InkAccess v2.5.0 • Built for Accessibility</p>
          </footer>
        </div>
      </div>
    </div>
  );
};

const StylingPanel = ({
  options,
  onUpdate
}: {
  options: StylingOptions;
  onUpdate: (updates: Partial<StylingOptions>) => void;
}) => {
  return (
    <div className="bg-white/5 border border-white/10 rounded-[32px] p-8 space-y-8">
      <div className="flex items-center gap-3 mb-2">
        <Edit3 className="w-5 h-5 text-indigo-400" />
        <h3 className="text-sm font-black uppercase tracking-widest text-white">Customize Document Styling</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        <div className="space-y-3">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">Primary Accent Color</label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={options.primaryColor}
              onChange={(e) => onUpdate({ primaryColor: e.target.value })}
              className="w-10 h-10 rounded-lg bg-transparent border-none cursor-pointer"
            />
            <input
              type="text"
              value={options.primaryColor}
              onChange={(e) => onUpdate({ primaryColor: e.target.value })}
              className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-xs font-mono focus:outline-none focus:border-indigo-500/50"
            />
          </div>
        </div>

        <div className="space-y-3">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">Font Family</label>
          <select
            value={options.fontFamily}
            onChange={(e) => onUpdate({ fontFamily: e.target.value })}
            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-xs focus:outline-none focus:border-indigo-500/50"
          >
            <option value="'Segoe UI', Tahoma, Geneva, Verdana, sans-serif">Modern Sans (Segoe UI)</option>
            <option value="'Inter', sans-serif">Inter (Clean)</option>
            <option value="Georgia, serif">Classic Serif (Georgia)</option>
            <option value="'Courier New', Courier, monospace">Monospace (Courier)</option>
            <option value="'Playfair Display', serif">Editorial (Playfair)</option>
          </select>
        </div>

        <div className="space-y-3">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">Content Max Width</label>
          <select
            value={options.contentMaxWidth}
            onChange={(e) => onUpdate({ contentMaxWidth: e.target.value })}
            className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-xs focus:outline-none focus:border-indigo-500/50"
          >
            <option value="700px">Narrow (700px)</option>
            <option value="900px">Standard (900px)</option>
            <option value="1100px">Wide (1100px)</option>
            <option value="100%">Full Width</option>
          </select>
        </div>

        <div className="space-y-3">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">Base Font Size</label>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="12"
              max="24"
              value={parseInt(options.fontSize)}
              onChange={(e) => onUpdate({ fontSize: `${e.target.value}px` })}
              className="flex-1 accent-indigo-500"
            />
            <span className="text-xs font-mono text-stone-400 w-8">{options.fontSize}</span>
          </div>
        </div>

        <div className="space-y-3">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">Line Height</label>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="1"
              max="2"
              step="0.1"
              value={parseFloat(options.lineHeight)}
              onChange={(e) => onUpdate({ lineHeight: e.target.value })}
              className="flex-1 accent-indigo-500"
            />
            <span className="text-xs font-mono text-stone-400 w-8">{options.lineHeight}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

const FullDocumentPreview = ({
  results,
  stylingOptions,
  conversionMode,
  noteLayoutFormat: initialLayout = 'continuous',
  onClose
}: {
  results: PageResult[];
  stylingOptions: StylingOptions;
  conversionMode: string;
  noteLayoutFormat?: 'continuous' | 'paginated';
  onClose: () => void;
}) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const [layoutMode, setLayoutMode] = useState<'continuous' | 'paginated'>(initialLayout);

  useEffect(() => {
    if (!window.MathJax) {
      const script = document.createElement('script');
      script.src = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml-full.js";
      script.async = true;
      script.id = "mathjax-script";
      window.MathJax = {
        tex: {
          inlineMath: [['\\(', '\\)']],
          displayMath: [['\\[', '\\]']]
        },
        options: {
          enableAssistiveMml: true
        }
      };
      document.head.appendChild(script);
    }

    // @ts-ignore
    if (window.MathJax && window.MathJax.typesetPromise) {
      setTimeout(() => {
        // @ts-ignore
        window.MathJax.typesetPromise().catch((err) => console.error('MathJax error:', err));
      }, 100);
    }
  }, [results, layoutMode]);

  // Construct continuous html content (diagram text is escaped, model HTML is sanitized)
  const processedPages = results.map(res => {
    let pageHtml = res.htmlContent;
    if (conversionMode === 'inline-diagrams' && res.diagrams && res.diagrams.length > 0) {
      pageHtml = replaceDiagramPlaceholders<DiagramData>(pageHtml, res.diagrams, diag => renderDiagramHtml(diag));
    }
    return sanitizeHtml(pageHtml);
  });

  return (
    <div className="fixed inset-0 z-[100] bg-stone-900/95 backdrop-blur-xl flex flex-col">
      <div className="flex items-center justify-between p-6 border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center border border-indigo-500/20">
            <Eye className="w-5 h-5 text-indigo-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Full Document Preview</h2>
            <p className="text-xs text-stone-500">
              {layoutMode === 'continuous' ? 'Continuous document view' : `Viewing all ${results.length} pages paginated`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex bg-white/10 p-1 rounded-2xl border border-white/10">
            <button
              onClick={() => setLayoutMode('continuous')}
              className={cn(
                "flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all",
                layoutMode === 'continuous' ? "bg-emerald-400 text-black shadow-md" : "text-stone-300 hover:text-white"
              )}
            >
              <ScrollText className="w-3.5 h-3.5" />
              Continuous
            </button>
            <button
              onClick={() => setLayoutMode('paginated')}
              className={cn(
                "flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all",
                layoutMode === 'paginated' ? "bg-white text-black shadow-md" : "text-stone-300 hover:text-white"
              )}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Paginated
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-3 hover:bg-white/10 rounded-full transition-colors text-stone-400 hover:text-white"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-12 bg-stone-100" ref={previewRef}>
        <div className="max-w-[900px] mx-auto space-y-12">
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
            .page-separator {
              border: 0;
              border-top: 1px dashed #cbd5e0;
              margin: 4rem 0;
              position: relative;
            }
            .page-separator::after {
              content: 'Page Break';
              position: absolute;
              top: -10px;
              left: 50%;
              transform: translateX(-50%);
              background: #f1f5f9;
              padding: 0 1rem;
              font-size: 10px;
              font-weight: 900;
              text-transform: uppercase;
              letter-spacing: 0.2em;
              color: #94a3b8;
            }
          `}</style>

          {layoutMode === 'continuous' ? (
            <div className="bg-white p-12 rounded-2xl shadow-xl border border-stone-200">
              <div
                className="page-content continuous-flow prose prose-stone max-w-none space-y-6"
                dangerouslySetInnerHTML={{ __html: processedPages.join('') }}
              />
            </div>
          ) : (
            results.map((res, idx) => (
              <div key={res.pageNumber} className="relative">
                <div className="bg-white p-12 rounded-2xl shadow-xl border border-stone-200">
                  <div className="mb-8 pb-4 border-b border-stone-100 flex justify-between items-center">
                    <span className="text-xs font-black uppercase tracking-widest text-stone-400">Page {res.pageNumber}</span>
                  </div>
                  <div className="page-content" dangerouslySetInnerHTML={{ __html: processedPages[idx] }} />
                </div>
                {idx < results.length - 1 && <hr className="page-separator" />}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const ManualDiagramSelector = ({
  pageImage,
  selections,
  onUpdate,
  onError
}: {
  pageImage: string;
  selections: ManualSelection[];
  onUpdate: (selections: ManualSelection[]) => void;
  onError?: (err: string) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPoints, setCurrentPoints] = useState<{ x: number; y: number }[]>([]);
  const [tool, setTool] = useState<'lasso' | 'rect'>('lasso');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'none' | 'move' | 'resize-tl' | 'resize-tr' | 'resize-bl' | 'resize-br'>('none');
  const [dragStart, setDragStart] = useState<{ x: number; y: number; bounds: ManualSelection['bounds'] } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.src = pageImage;
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      // Draw existing selections
      selections.forEach(sel => {
        const isSelected = sel.id === selectedId;
        const { xmin, ymin, xmax, ymax } = sel.bounds;

        ctx.beginPath();
        ctx.strokeStyle = isSelected ? '#34d399' : '#10b981'; // emerald-400 vs emerald-500
        ctx.lineWidth = isSelected ? 4 : 2;
        ctx.setLineDash(isSelected ? [] : [5, 5]);

        if (sel.points.length > 1 && !isSelected) {
          ctx.moveTo(sel.points[0].x * canvas.width / 1000, sel.points[0].y * canvas.height / 1000);
          sel.points.forEach(p => ctx.lineTo(p.x * canvas.width / 1000, p.y * canvas.height / 1000));
          ctx.closePath();
        } else {
          ctx.rect(
            xmin * canvas.width / 1000,
            ymin * canvas.height / 1000,
            (xmax - xmin) * canvas.width / 1000,
            (ymax - ymin) * canvas.height / 1000
          );
        }
        ctx.stroke();
        ctx.fillStyle = isSelected ? 'rgba(52, 211, 153, 0.15)' : 'rgba(16, 185, 129, 0.1)';
        ctx.fill();
        ctx.setLineDash([]);

        if (isSelected) {
          // Draw handles
          const handleSize = 10;
          const handles = [
            { x: xmin, y: ymin, cursor: 'nwse-resize' }, // tl
            { x: xmax, y: ymin, cursor: 'nesw-resize' }, // tr
            { x: xmin, y: ymax, cursor: 'nesw-resize' }, // bl
            { x: xmax, y: ymax, cursor: 'nwse-resize' }, // br
          ];

          handles.forEach(h => {
            ctx.fillStyle = '#ffffff';
            ctx.shadowBlur = 4;
            ctx.shadowColor = 'rgba(0,0,0,0.3)';
            ctx.fillRect(
              h.x * canvas.width / 1000 - handleSize / 2,
              h.y * canvas.height / 1000 - handleSize / 2,
              handleSize,
              handleSize
            );
            ctx.shadowBlur = 0;
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 2;
            ctx.strokeRect(
              h.x * canvas.width / 1000 - handleSize / 2,
              h.y * canvas.height / 1000 - handleSize / 2,
              handleSize,
              handleSize
            );
          });
        }
      });

      // Draw current selection
      if (isDrawing && currentPoints.length > 1) {
        ctx.beginPath();
        ctx.strokeStyle = '#fbbf24'; // amber-400
        ctx.lineWidth = 3;
        ctx.moveTo(currentPoints[0].x * canvas.width / 1000, currentPoints[0].y * canvas.height / 1000);
        if (tool === 'lasso') {
          currentPoints.forEach(p => ctx.lineTo(p.x * canvas.width / 1000, p.y * canvas.height / 1000));
        } else {
          const start = currentPoints[0];
          const end = currentPoints[currentPoints.length - 1];
          ctx.rect(
            start.x * canvas.width / 1000,
            start.y * canvas.height / 1000,
            (end.x - start.x) * canvas.width / 1000,
            (end.y - start.y) * canvas.height / 1000
          );
        }
        ctx.stroke();
      }
    };

    draw();
  }, [pageImage, selections, isDrawing, currentPoints, tool, selectedId]);

  const [isAutoDetecting, setIsAutoDetecting] = useState(false);

  const autoDetectDiagrams = async () => {
    if (isAutoDetecting) return;
    setIsAutoDetecting(true);

    try {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const imageBase64 = canvas.toDataURL('image/png').split(',')[1];

      const prompt = `
        Identify ONLY substantial standalone diagrams, graphs, charts, geometry, and technical illustrations on this page.

        STRICT EXCLUSIONS (CRITICAL):
        - DO NOT detect handwritten annotations, margin notes, student remarks, teacher comments, or corrections.
        - DO NOT detect underlines under words, circles around text, or curly bracket markings.
        - DO NOT detect arrows pointing to words or sentences (callout arrows).
        - DO NOT detect isolated formulas, equations, single letters, or page numbers.
        - Standalone figures ONLY: coordinate plots with axes, standalone geometric sketches, flowcharts, circuits, or chemical molecules.

        Return their bounding boxes in normalized coordinates [ymin, xmin, ymax, xmax] (0-1000).
        
        Return your response in JSON format:
        {
          "diagrams": [
            { "box_2d": [ymin, xmin, ymax, xmax], "label": "diagram description" }
          ]
        }
      `;

      const response = await generateContentWithRetry({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "image/png", data: imageBase64 } }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json"
        }
      });

      const data = safeJsonParse<{ diagrams?: any[] }>(response.text, {});
      if (data.diagrams && Array.isArray(data.diagrams)) {
        const newSelections: ManualSelection[] = data.diagrams.map((d: any, idx: number) => {
          const [ymin, xmin, ymax, xmax] = d.box_2d;
          return {
            id: `auto-${Math.random().toString(36).substr(2, 9)}`,
            bounds: { xmin, ymin, xmax, ymax },
            points: [
              { x: xmin, y: ymin },
              { x: xmax, y: ymin },
              { x: xmax, y: ymax },
              { x: xmin, y: ymax }
            ],
            alt: d.label || ''
          };
        });
        onUpdate([...selections, ...newSelections]);
      }
    } catch (err) {
      console.error('Auto-detect error:', err);
      if (onError) {
        onError(formatErrorMessage(err, 'Failed to auto-detect diagrams on this page.'));
      }
    } finally {
      setIsAutoDetecting(false);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = ((e.clientX - rect.left) * scaleX / canvas.width) * 1000;
    const y = ((e.clientY - rect.top) * scaleY / canvas.height) * 1000;

    // Check for handle hits first
    if (selectedId) {
      const sel = selections.find(s => s.id === selectedId);
      if (sel) {
        const handleSize = 15; // Larger hit area
        const { xmin, ymin, xmax, ymax } = sel.bounds;

        if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymin) < handleSize) {
          setDragMode('resize-tl');
          setDragStart({ x, y, bounds: { ...sel.bounds } });
          return;
        }
        if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymin) < handleSize) {
          setDragMode('resize-tr');
          setDragStart({ x, y, bounds: { ...sel.bounds } });
          return;
        }
        if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymax) < handleSize) {
          setDragMode('resize-bl');
          setDragStart({ x, y, bounds: { ...sel.bounds } });
          return;
        }
        if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymax) < handleSize) {
          setDragMode('resize-br');
          setDragStart({ x, y, bounds: { ...sel.bounds } });
          return;
        }

        // Check for move hit
        if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) {
          setDragMode('move');
          setDragStart({ x, y, bounds: { ...sel.bounds } });
          return;
        }
      }
    }

    // Check for selection hit
    const hit = selections.find(sel =>
      x >= sel.bounds.xmin && x <= sel.bounds.xmax &&
      y >= sel.bounds.ymin && y <= sel.bounds.ymax
    );

    if (hit) {
      setSelectedId(hit.id);
      setDragMode('move');
      setDragStart({ x, y, bounds: { ...hit.bounds } });
    } else {
      setSelectedId(null);
      setIsDrawing(true);
      setCurrentPoints([{ x, y }]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = ((e.clientX - rect.left) * scaleX / canvas.width) * 1000;
    const y = ((e.clientY - rect.top) * scaleY / canvas.height) * 1000;

    if (dragMode !== 'none' && selectedId && dragStart) {
      const dx = x - dragStart.x;
      const dy = y - dragStart.y;
      const newBounds = { ...dragStart.bounds };

      if (dragMode === 'move') {
        newBounds.xmin += dx;
        newBounds.xmax += dx;
        newBounds.ymin += dy;
        newBounds.ymax += dy;
      } else if (dragMode === 'resize-tl') {
        newBounds.xmin = Math.min(dragStart.bounds.xmax - 10, dragStart.bounds.xmin + dx);
        newBounds.ymin = Math.min(dragStart.bounds.ymax - 10, dragStart.bounds.ymin + dy);
      } else if (dragMode === 'resize-tr') {
        newBounds.xmax = Math.max(dragStart.bounds.xmin + 10, dragStart.bounds.xmax + dx);
        newBounds.ymin = Math.min(dragStart.bounds.ymax - 10, dragStart.bounds.ymin + dy);
      } else if (dragMode === 'resize-bl') {
        newBounds.xmin = Math.min(dragStart.bounds.xmax - 10, dragStart.bounds.xmin + dx);
        newBounds.ymax = Math.max(dragStart.bounds.ymin + 10, dragStart.bounds.ymax + dy);
      } else if (dragMode === 'resize-br') {
        newBounds.xmax = Math.max(dragStart.bounds.xmin + 10, dragStart.bounds.xmax + dx);
        newBounds.ymax = Math.max(dragStart.bounds.ymin + 10, dragStart.bounds.ymax + dy);
      }

      const updatedSelections = selections.map(s =>
        s.id === selectedId ? {
          ...s, bounds: newBounds, points: [
            { x: newBounds.xmin, y: newBounds.ymin },
            { x: newBounds.xmax, y: newBounds.ymin },
            { x: newBounds.xmax, y: newBounds.ymax },
            { x: newBounds.xmin, y: newBounds.ymax }
          ]
        } : s
      );
      onUpdate(updatedSelections);
      return;
    }

    if (!isDrawing) {
      // Update cursor
      let cursor = 'crosshair';
      if (selectedId) {
        const sel = selections.find(s => s.id === selectedId);
        if (sel) {
          const handleSize = 15;
          const { xmin, ymin, xmax, ymax } = sel.bounds;
          if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymin) < handleSize) cursor = 'nwse-resize';
          else if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymin) < handleSize) cursor = 'nesw-resize';
          else if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymax) < handleSize) cursor = 'nesw-resize';
          else if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymax) < handleSize) cursor = 'nwse-resize';
          else if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) cursor = 'move';
        }
      }
      if (cursor === 'crosshair') {
        const hit = selections.find(sel =>
          x >= sel.bounds.xmin && x <= sel.bounds.xmax &&
          y >= sel.bounds.ymin && y <= sel.bounds.ymax
        );
        if (hit) cursor = 'pointer';
      }
      if (containerRef.current) containerRef.current.style.cursor = cursor;
      return;
    }

    if (tool === 'lasso') {
      setCurrentPoints(prev => [...prev, { x, y }]);
    } else {
      setCurrentPoints(prev => [prev[0], { x, y }]);
    }
  };

  const handleMouseUp = () => {
    if (dragMode !== 'none') {
      setDragMode('none');
      setDragStart(null);
      return;
    }

    if (!isDrawing || currentPoints.length < 2) {
      setIsDrawing(false);
      return;
    }

    const xmin = Math.min(...currentPoints.map(p => p.x));
    const ymin = Math.min(...currentPoints.map(p => p.y));
    const xmax = Math.max(...currentPoints.map(p => p.x));
    const ymax = Math.max(...currentPoints.map(p => p.y));

    const newId = `manual-${Math.random().toString(36).substr(2, 9)}`;
    const newSelection: ManualSelection = {
      id: newId,
      points: tool === 'lasso' ? currentPoints : [
        { x: xmin, y: ymin },
        { x: xmax, y: ymin },
        { x: xmax, y: ymax },
        { x: xmin, y: ymax }
      ],
      bounds: { xmin, ymin, xmax, ymax }
    };

    onUpdate([...selections, newSelection]);
    setSelectedId(newId);
    setIsDrawing(false);
    setCurrentPoints([]);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-white/5 p-3 rounded-xl border border-white/10">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTool('lasso')}
            className={cn(
              "p-2 rounded-lg transition-all",
              tool === 'lasso' ? "bg-emerald-500 text-black" : "hover:bg-white/10 text-stone-400"
            )}
            title="Lasso Tool"
          >
            <Wand2 className="w-5 h-5" />
          </button>
          <button
            onClick={() => setTool('rect')}
            className={cn(
              "p-2 rounded-lg transition-all",
              tool === 'rect' ? "bg-emerald-500 text-black" : "hover:bg-white/10 text-stone-400"
            )}
            title="Rectangle Tool"
          >
            <Maximize2 className="w-5 h-5" />
          </button>
          <div className="w-px h-6 bg-white/10 mx-2" />
          <button
            onClick={() => onUpdate([])}
            className="p-2 rounded-lg hover:bg-red-500/20 text-red-400 transition-all"
            title="Clear All"
          >
            <Trash2 className="w-5 h-5" />
          </button>

          <div className="w-px h-6 bg-white/10 mx-2" />

          <button
            onClick={autoDetectDiagrams}
            disabled={isAutoDetecting}
            className={cn(
              "px-3 py-1.5 rounded-lg transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-widest",
              isAutoDetecting ? "bg-indigo-500/20 text-indigo-400" : "bg-indigo-500 text-white hover:bg-indigo-600 shadow-lg shadow-indigo-500/20"
            )}
          >
            {isAutoDetecting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
            {isAutoDetecting ? "Detecting..." : "AI Auto-Detect"}
          </button>
        </div>
        <div className="text-[10px] font-bold uppercase tracking-widest text-stone-500 flex items-center gap-4">
          <span className="text-emerald-500/60">Click to select • Drag to move/resize</span>
          <span>{selections.length} Diagrams Selected</span>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-2xl border border-white/10 bg-black cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <canvas ref={canvasRef} className="max-w-full h-auto" />
        {selections.map(sel => sel.id === selectedId && (
          <button
            key={sel.id}
            onClick={(e) => {
              e.stopPropagation();
              onUpdate(selections.filter(s => s.id !== sel.id));
              setSelectedId(null);
            }}
            style={{
              left: `${sel.bounds.xmax / 10}%`,
              top: `${sel.bounds.ymin / 10}%`,
            }}
            className="absolute p-1.5 bg-red-500 text-white rounded-full shadow-xl hover:bg-red-600 hover:scale-110 transition-all -translate-x-1/2 -translate-y-1/2 z-20 border-2 border-white"
            title="Delete Selection"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ))}
      </div>

      {selectedId && (
        <div className="bg-white/5 p-4 rounded-xl border border-white/10 space-y-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Type className="w-4 h-4 text-emerald-500" />
              <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">Diagram Alt Text</span>
            </div>
            <button
              onClick={() => setSelectedId(null)}
              className="text-[10px] font-bold uppercase tracking-widest text-stone-500 hover:text-white transition-colors"
            >
              Done
            </button>
          </div>
          <textarea
            value={selections.find(s => s.id === selectedId)?.alt || ''}
            onChange={(e) => {
              const updated = selections.map(s =>
                s.id === selectedId ? { ...s, alt: e.target.value } : s
              );
              onUpdate(updated);
            }}
            placeholder="Describe this diagram (optional - AI will generate if left blank)..."
            className="w-full bg-black/40 border border-white/10 rounded-lg p-3 text-sm text-white placeholder:text-stone-600 focus:outline-none focus:border-emerald-500/50 transition-colors min-h-[80px] resize-none"
          />
        </div>
      )}
    </div>
  );
};

const DiagramEditor = ({
  diagram,
  onUpdate
}: {
  diagram: DiagramData;
  onUpdate: (updates: Partial<DiagramData>) => void;
  key?: string;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isErasing, setIsErasing] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [brushSize, setBrushSize] = useState(20);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isRefining, setIsRefining] = useState(false);

  // Image filters
  const [contrast, setContrast] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [isInverted, setIsInverted] = useState(false);

  // History management
  const [history, setHistory] = useState<string[]>([diagram.editedBase64]);
  const [historyIndex, setHistoryIndex] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Apply filters
      ctx.filter = `contrast(${contrast}%) brightness(${brightness}%) ${isInverted ? 'invert(100%)' : ''}`;
      ctx.drawImage(img, 0, 0);
      ctx.filter = 'none'; // Reset for drawing
    };
    img.src = history[historyIndex];
  }, [historyIndex, history, contrast, brightness, isInverted]);

  const addToHistory = (newBase64: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newBase64);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
    onUpdate({ editedBase64: newBase64 });
  };

  const refineWithAI = async () => {
    if (isRefining) return;
    setIsRefining(true);

    try {
      const imageBase64 = diagram.editedBase64.split(',')[1];

      const prompt = `
        Analyze this cropped diagram from handwritten lecture notes.
        
        TASK:
        1. Provide an extremely detailed, high-fidelity technical description for accessibility (alt text).
        2. Identify all labels, axes, trends, and components.
        3. If there is background noise, stray marks, or unrelated text, ignore them in your description.
        4. If the diagram is a graph, identify the type, the variables on each axis, and the key data points.
        
        Return your response in JSON format:
        {
          "refinedAlt": "The detailed description here...",
          "suggestedTitle": "A short descriptive title"
        }
      `;

      const response = await generateContentWithRetry({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "image/png", data: imageBase64 } }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json"
        }
      });

      const data = safeJsonParse<{ refinedAlt?: unknown; suggestedTitle?: unknown }>(response.text, {});
      const updates: Partial<DiagramData> = {};
      if (typeof data.refinedAlt === 'string' && data.refinedAlt.trim()) {
        updates.alt = data.refinedAlt.trim();
      }
      // Keep the suggested title instead of discarding it
      if (typeof data.suggestedTitle === 'string' && data.suggestedTitle.trim()) {
        updates.title = data.suggestedTitle.trim().slice(0, 200);
      }
      if (Object.keys(updates).length > 0) {
        onUpdate(updates);
      }
    } catch (err) {
      console.error('AI Refinement error:', err);
    } finally {
      setIsRefining(false);
    }
  };

  const undo = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      onUpdate({ editedBase64: history[newIndex] });
    }
  };

  const redo = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      onUpdate({ editedBase64: history[newIndex] });
    }
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isErasing) return;
    setIsDrawing(true);
    draw(e);
  };

  const stopDrawing = () => {
    if (isDrawing) {
      setIsDrawing(false);
      const canvas = canvasRef.current;
      if (canvas) {
        addToHistory(canvas.toDataURL('image/png'));
      }
    }
  };

  const applyFilters = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    addToHistory(canvas.toDataURL('image/png'));
    // Reset filters after applying to history to avoid double application
    setContrast(100);
    setBrightness(100);
    setIsInverted(false);
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    let clientX, clientY;
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    setMousePos({ x: clientX - rect.left, y: clientY - rect.top });

    if (!isDrawing || !isErasing) return;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  return (
    <div className="group relative bg-stone-50 rounded-2xl p-6 border border-stone-200 my-8 transition-all hover:shadow-md">
      {(diagram.needsReview || diagram.title) && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          {diagram.title && (
            <span className="text-sm font-bold text-stone-700">{diagram.title}</span>
          )}
          {diagram.needsReview && (
            <span
              role="status"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-black uppercase tracking-widest"
              title="This diagram was inserted automatically because the model did not place it. Check its position and description."
            >
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              Needs review
            </span>
          )}
          {diagram.needsReview && (
            <button
              type="button"
              onClick={() => onUpdate({ needsReview: false })}
              className="text-[10px] font-bold uppercase tracking-widest text-stone-500 hover:text-stone-800 underline"
            >
              Mark reviewed
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-4">
          <button
            onClick={() => setIsErasing(!isErasing)}
            className={cn(
              "p-2 rounded-lg transition-colors flex items-center gap-2 text-xs font-bold uppercase tracking-widest",
              isErasing ? "bg-emerald-500 text-white" : "bg-stone-200 text-stone-600 hover:bg-stone-300"
            )}
          >
            <Eraser className="w-4 h-4" />
            {isErasing ? "Eraser Active" : "Eraser"}
          </button>

          {isErasing && (
            <div className="flex items-center gap-2 bg-stone-100 px-3 py-1.5 rounded-lg border border-stone-200">
              <span className="text-[10px] font-bold text-stone-400 uppercase">Size</span>
              <input
                type="range"
                min="5"
                max="100"
                value={brushSize}
                onChange={(e) => setBrushSize(parseInt(e.target.value))}
                className="w-20 accent-emerald-500"
              />
              <span className="text-[10px] font-bold text-stone-600">{brushSize}px</span>
            </div>
          )}

          <div className="h-4 w-px bg-stone-300 mx-2" />

          <div className="flex items-center gap-2">
            <Minimize2 className="w-4 h-4 text-stone-400" />
            <input
              type="range"
              min="10"
              max="300"
              value={diagram.width}
              onChange={(e) => onUpdate({ width: parseInt(e.target.value) })}
              className="w-32 accent-emerald-500"
            />
            <Maximize2 className="w-4 h-4 text-stone-400" />
            <span className="text-[10px] font-bold text-stone-400 ml-2">{diagram.width}%</span>
          </div>

          <div className="h-4 w-px bg-stone-300 mx-2" />

          <button
            onClick={refineWithAI}
            disabled={isRefining}
            className={cn(
              "p-2 rounded-lg transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-widest",
              isRefining ? "bg-indigo-500/20 text-indigo-400" : "bg-indigo-500 text-white hover:bg-indigo-600 shadow-lg shadow-indigo-500/20"
            )}
          >
            {isRefining ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {isRefining ? "Refining..." : "Refine with AI"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={undo}
            disabled={historyIndex === 0}
            className="p-2 text-stone-400 hover:text-stone-600 disabled:opacity-30 transition-colors"
            title="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={historyIndex === history.length - 1}
            className="p-2 text-stone-400 hover:text-stone-600 disabled:opacity-30 transition-colors"
            title="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-stone-300 mx-1" />

          <button
            onClick={() => {
              const canvas = canvasRef.current;
              const ctx = canvas?.getContext('2d');
              if (canvas && ctx) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                addToHistory(canvas.toDataURL('image/png'));
              }
            }}
            className="p-2 text-stone-400 hover:text-red-500 transition-colors flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest"
            title="Clear entire diagram"
          >
            <Trash2 className="w-4 h-4" />
            Clear
          </button>

          <button
            onClick={() => {
              addToHistory(diagram.originalBase64);
            }}
            className="p-2 text-stone-400 hover:text-stone-600 transition-colors flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest"
            title="Reset to original"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6 bg-stone-100 p-4 rounded-xl border border-stone-200">
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500 flex justify-between">
            Contrast <span>{contrast}%</span>
          </label>
          <input
            type="range" min="50" max="200" value={contrast}
            onChange={(e) => setContrast(parseInt(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </div>
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-stone-500 flex justify-between">
            Brightness <span>{brightness}%</span>
          </label>
          <input
            type="range" min="50" max="200" value={brightness}
            onChange={(e) => setBrightness(parseInt(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </div>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => setIsInverted(!isInverted)}
            className={cn(
              "w-full py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all border",
              isInverted ? "bg-stone-800 text-white border-stone-700" : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"
            )}
          >
            {isInverted ? "Inverted" : "Invert Colors"}
          </button>
          <button
            onClick={applyFilters}
            disabled={contrast === 100 && brightness === 100 && !isInverted}
            className={cn(
              "w-full py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all border",
              contrast === 100 && brightness === 100 && !isInverted
                ? "bg-stone-200 text-stone-400 border-stone-200 cursor-not-allowed"
                : "bg-emerald-500 text-white border-emerald-600 hover:bg-emerald-600 shadow-sm"
            )}
          >
            Apply Filters
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-stone-200 bg-white cursor-none mb-6">
        <canvas
          ref={canvasRef}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          style={{
            width: `${diagram.width}%`,
            height: 'auto',
            display: 'block',
            margin: '0 auto'
          }}
        />
        {isErasing && (
          <div
            className="absolute pointer-events-none border-2 border-emerald-500 rounded-full bg-emerald-500/20"
            style={{
              left: mousePos.x,
              top: mousePos.y,
              width: brushSize * (canvasRef.current ? (canvasRef.current.getBoundingClientRect().width / canvasRef.current.width) : 1),
              height: brushSize * (canvasRef.current ? (canvasRef.current.getBoundingClientRect().width / canvasRef.current.width) : 1),
              transform: 'translate(-50%, -50%)',
              zIndex: 10
            }}
          />
        )}
      </div>

      <div className="mt-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-stone-500">
            <Type className="w-4 h-4" />
            <span className="text-xs font-black uppercase tracking-widest">Accessibility Description</span>
          </div>
          {diagram.alt && (
            <span className="text-[10px] font-bold text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full">
              Description Active
            </span>
          )}
        </div>

        <textarea
          value={diagram.alt}
          onChange={(e) => onUpdate({ alt: e.target.value })}
          placeholder="Describe this diagram in detail (axes, labels, trends, etc.) for someone who cannot see it..."
          className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500/50 transition-all min-h-[100px] shadow-inner"
        />

        {diagram.alt && (
          <div className="bg-stone-50 rounded-xl p-5 border border-stone-200/60 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-1 h-4 bg-emerald-500 rounded-full" />
              <span className="text-[10px] font-black uppercase tracking-[0.15em] text-stone-400">Final Document Preview</span>
            </div>
            <div className="text-xs text-stone-600 leading-relaxed italic border-l-2 border-stone-300 pl-4">
              <strong className="not-italic text-stone-800 uppercase text-[10px] tracking-wider block mb-1">Visual Description:</strong>
              {diagram.alt}
            </div>
          </div>
        )}
        <p className="text-[10px] text-stone-400 leading-relaxed">
          This description is mandatory for WCAG compliance. It will be rendered as a styled box directly below the image in your exported document.
        </p>
      </div>
    </div>
  );
};

const RequestChangesSection = ({
  onApplyChanges,
  isProcessing,
  totalPages,
  initialPage = 'all',
  compact = false
}: {
  onApplyChanges: (request: string, pageNumber: number | 'all') => void,
  isProcessing: boolean,
  totalPages: number,
  initialPage?: number | 'all',
  compact?: boolean
}) => {
  const [request, setRequest] = useState('');
  const [targetPage, setTargetPage] = useState<number | 'all'>(initialPage);

  useEffect(() => {
    setTargetPage(initialPage);
  }, [initialPage]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (request.trim()) {
      onApplyChanges(request, targetPage);
    }
  };

  if (compact) {
    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        <textarea
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="What would you like to change on this page?"
          className="w-full bg-white border border-white/10 rounded-2xl p-4 text-stone-900 placeholder:text-stone-500 focus:outline-none focus:border-indigo-500/50 transition-colors min-h-[100px] resize-none text-sm"
        />
        <button
          type="submit"
          disabled={!request.trim() || isProcessing}
          className="w-full bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black uppercase tracking-widest py-3 rounded-xl flex items-center justify-center gap-3 transition-all text-xs"
        >
          {isProcessing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
          Apply Changes to Page {targetPage}
        </button>
      </form>
    );
  }

  return (
    <div className="bg-white/5 border border-white/10 rounded-[48px] p-12 mt-24">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-4 mb-8">
          <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center border border-indigo-500/20">
            <Wand2 className="w-6 h-6 text-indigo-500" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-white">Request AI Changes</h2>
            <p className="text-stone-500 text-sm">Ask the AI to fix or improve the conversion</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="flex flex-col gap-4">
            <label className="text-xs font-black uppercase tracking-widest text-stone-400">Apply to:</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTargetPage('all')}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest transition-all border",
                  targetPage === 'all'
                    ? "bg-indigo-500 text-white border-indigo-400 shadow-lg shadow-indigo-500/20"
                    : "bg-white/5 text-stone-500 border-white/10 hover:bg-white/10"
                )}
              >
                All Pages
              </button>
              {Array.from({ length: totalPages }).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setTargetPage(i + 1)}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest transition-all border",
                    targetPage === i + 1
                      ? "bg-indigo-500 text-white border-indigo-400 shadow-lg shadow-indigo-500/20"
                      : "bg-white/5 text-stone-500 border-white/10 hover:bg-white/10"
                  )}
                >
                  Page {i + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <label className="text-xs font-black uppercase tracking-widest text-stone-400">What would you like to change?</label>
            <textarea
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="e.g., 'Correct the formula in the second paragraph', 'Extract the diagram at the bottom more clearly', 'Use a more formal tone'..."
              className="w-full bg-white border border-white/10 rounded-3xl p-6 text-stone-900 placeholder:text-stone-500 focus:outline-none focus:border-indigo-500/50 transition-colors min-h-[120px] resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={!request.trim() || isProcessing}
            className="w-full bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black uppercase tracking-widest py-4 rounded-2xl flex items-center justify-center gap-3 transition-all"
          >
            {isProcessing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Wand2 className="w-5 h-5" />}
            {targetPage === 'all' ? 'Apply Changes to All Pages' : `Apply Changes to Page ${targetPage}`}
          </button>

          <p className="text-center text-[10px] text-stone-500 uppercase tracking-widest font-bold">
            {targetPage === 'all'
              ? "This will re-process all pages using your specific instructions."
              : `This will re-process only Page ${targetPage} using your specific instructions.`}
          </p>
        </form>
      </div>
    </div>
  );
};

const checkAccessibility = (html: string): AccessibilityIssue[] => {
  const issues: AccessibilityIssue[] = [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Check heading hierarchy
  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  let lastLevel = 3; // Template starts at h3 for page sections, so page content should be h4+
  headings.forEach((h) => {
    const level = parseInt(h.tagName[1]);
    if (level > lastLevel + 1) {
      issues.push({
        type: 'warning',
        message: `Heading level skipped: ${h.tagName} follows a level ${lastLevel} context.`
      });
    }
    lastLevel = level;
  });

  // Check for visual descriptions if diagrams are mentioned
  const text = doc.body.textContent?.toLowerCase() || '';
  const hasDiagramKeywords = ['diagram', 'graph', 'chart', 'figure', 'illustration', 'sketch', 'drawing'].some(kw => text.includes(kw));
  const hasVisualDesc = doc.querySelector('.visual-desc') !== null;
  const hasPlaceholders = doc.querySelector('diagram-placeholder') !== null;

  if (hasDiagramKeywords && !hasVisualDesc && !hasPlaceholders) {
    issues.push({
      type: 'warning',
      message: 'Diagram keywords detected but no .visual-desc container or diagram placeholder found for accessibility.'
    });
  }

  // Check for alt text on any images in the content
  const images = doc.querySelectorAll('img');
  images.forEach((img) => {
    if (!img.alt) {
      issues.push({
        type: 'error',
        message: 'Image found in content without alt text.'
      });
    }
  });

  // Check for MathJax delimiters
  const hasMath = text.includes('\\(') || text.includes('\\[') || text.includes('$');
  if (hasMath && !text.includes('\\(') && !text.includes('\\[') && text.includes('$')) {
    issues.push({
      type: 'error',
      message: 'Single dollar sign ($) detected for math. Use \\( and \\[ for better accessibility.'
    });
  }

  return issues;
};

const resultCache = new Map<string, PageResult>();

const compressImage = async (base64: string, maxWidth = 1600, quality = 0.75): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > maxWidth) {
        height = (maxWidth / width) * height;
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = base64;
  });
};

const normalizeHtmlStructure = (html: string): string => {
  if (!html || typeof html !== 'string') return '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;

  // 1. Convert any h1, h2, h3 inside page content to h4 to keep outer section headings clean and notes hierarchy uniform
  body.querySelectorAll('h1, h2, h3').forEach(h => {
    const h4 = doc.createElement('h4');
    h4.innerHTML = h.innerHTML;
    if (h.id) h4.id = h.id;
    h.parentNode?.replaceChild(h4, h);
  });

  // 2. Remove box containers (.definition, .theorem, .example, .important, .warning, .solution, .steps, .page-content)
  // by cleanly unwrapping their child nodes into the parent!
  const boxClasses = ['definition', 'theorem', 'example', 'important', 'warning', 'solution', 'steps', 'page-content'];
  boxClasses.forEach(cls => {
    body.querySelectorAll(`.${cls}`).forEach(el => {
      const parent = el.parentNode;
      if (!parent) return;
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
    });
  });

  // 3. Promote bold pseudo-headings and numbered paragraph titles into real semantic headings <h4> or <h5>
  // Patterns like:
  // - <p><strong>1. Introduction</strong></p> -> <h4>1. Introduction</h4>
  // - <p><b>Q2: Solve for x</b></p> -> <h4>Q2: Solve for x</h4>
  // - <p><strong>Theorem 2.1: ...</strong></p> -> <h4>Theorem 2.1: ...</h4>
  // - <p><strong>Step 1: ...</strong></p> -> <h5>Step 1: ...</h5>
  // - <p><strong>(a) Algebraic Method</strong></p> -> <h5>(a) Algebraic Method</h5>
  const majorHeadingPattern = /^(\d+[\.\)]|\(?\d+\)?|Q\d+[\.\:]?|Question\s*\d+[\.\:]?|Problem\s*\d+[\.\:]?|Theorem\s*[\d\.]*[\.\:]?|Definition\s*[\d\.]*[\.\:]?|Lemma\s*[\d\.]*[\.\:]?|Proposition\s*[\d\.]*[\.\:]?|Example\s*\d+[\.\:]?|Exercise\s*\d+[\.\:]?|Part\s+[A-Z\d]+[\.\:]?|Section\s*[\d\.]+[\.\:]?|[I|V|X]+\.|\([I|V|X]+\))/i;
  const subHeadingPattern = /^(\([a-z]\)|[a-z]\)|[a-z]\.|\([i|v|x]+\)|Case\s*\d+[\.\:]?|Step\s*\d+[\.\:]?|Method\s*[\d\w]+[\.\:]?|Option\s*[\d\w]+[\.\:]?)/i;

  body.querySelectorAll('p').forEach(p => {
    const trimmedText = p.textContent?.trim() || '';
    if (!trimmedText) return;

    // Check if the <p> consists of a single <strong>/<b> child
    const isSingleStrong = p.children.length === 1 && (p.children[0].tagName === 'STRONG' || p.children[0].tagName === 'B');
    const firstChildText = isSingleStrong ? p.children[0].textContent?.trim() || '' : '';

    if (isSingleStrong && firstChildText.length > 0 && firstChildText.length < 150) {
      if (majorHeadingPattern.test(firstChildText)) {
        const h4 = doc.createElement('h4');
        h4.innerHTML = p.children[0].innerHTML;
        p.parentNode?.replaceChild(h4, p);
        return;
      } else if (subHeadingPattern.test(firstChildText)) {
        const h5 = doc.createElement('h5');
        h5.innerHTML = p.children[0].innerHTML;
        p.parentNode?.replaceChild(h5, p);
        return;
      }
    }

    // Check if whole paragraph is a short standalone numbered heading line (e.g. "24. What is Cauchyness good for?")
    if (trimmedText.length < 120 && !trimmedText.includes('\n')) {
      if (majorHeadingPattern.test(trimmedText) && !trimmedText.endsWith('.') && !trimmedText.includes(' if ') && !trimmedText.includes(' because ')) {
        const h4 = doc.createElement('h4');
        h4.innerHTML = p.innerHTML;
        p.parentNode?.replaceChild(h4, p);
        return;
      } else if (subHeadingPattern.test(trimmedText) && trimmedText.length < 80) {
        const h5 = doc.createElement('h5');
        h5.innerHTML = p.innerHTML;
        p.parentNode?.replaceChild(h5, p);
        return;
      }
    }
  });

  // 4. Fix fragmented numbers where the question/section number is stranded in a <p> immediately before an <h4> or <h5>
  // e.g. <p>24.</p><h4>What is Cauchyness good for?</h4> => <h4>24. What is Cauchyness good for?</h4>
  // e.g. <p>(a)</p><h5>Method 1</h5> => <h5>(a) Method 1</h5>
  // e.g. <p>1.</p><p>First sentence</p> => <p><strong>1.</strong> First sentence</p>
  const children = Array.from(body.children);
  for (let i = 0; i < children.length - 1; i++) {
    const current = children[i];
    const next = children[i + 1];
    if (current && current.parentNode && current.tagName.toLowerCase() === 'p') {
      const pText = current.textContent?.trim() || '';
      const isStandaloneNumber = /^(\d+[\.\)]|\(?\d+\)?|Q\d+[\.\:]?|Question\s*\d+[\.\:]?|Problem\s*\d+[\.\:]?|Theorem\s*\d+[\.\:]?|Part\s+[A-Z\d]+[\.\:]?|\([a-z]\)|[a-z]\)|\([i|v|x]+\)|Case\s*\d+[\.\:]?|Step\s*\d+[\.\:]?)$/i.test(pText);

      if (isStandaloneNumber) {
        if (next && (next.tagName.toLowerCase() === 'h4' || next.tagName.toLowerCase() === 'h5' || next.tagName.toLowerCase() === 'h6')) {
          const nextText = next.textContent?.trim() || '';
          if (!nextText.startsWith(pText)) {
            next.innerHTML = `${pText} ${next.innerHTML}`.replace(/\s+/g, ' ');
          }
          current.remove();
        } else if (next && next.tagName.toLowerCase() === 'p') {
          next.innerHTML = `<strong>${pText}</strong> ${next.innerHTML}`.replace(/\s+/g, ' ');
          current.remove();
        }
      }
    }
  }

  // 5. Wrap any bare text nodes in <p>
  Array.from(body.childNodes).forEach(node => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      const p = doc.createElement('p');
      p.textContent = node.textContent.trim();
      body.replaceChild(p, node);
    }
  });

  return body.innerHTML;
};

const runWcagCleanup = async (html: string, pageNumber: number, requestOptions: RequestOptions = {}): Promise<string> => {
  const prompt = `
    You are an accessibility and document structure expert specializing in WCAG 2.2 Level AA compliance for handwritten academic notes.
    
    TASK: Clean up the following HTML transcription of handwritten lecture notes to ensure full WCAG 2.2 AA compliance, preserve all numbering and headings, and maintain a clean semantic notes structure without boxes.
    
    CURRENT HTML (Page ${pageNumber}):
    ${html}
    
    CRITICAL RULES:
    1. PRESERVE ALL NUMBERINGS & HEADINGS (DO NOT MISS OR DROP ANY NUMBER):
       - Maintain all numbered questions, section numbers, theorem numbers, exercise numbers, and list markers (e.g. 1., 2., 24., Q1., Question 3, (a), (b), (i), (ii), Case 1, Step 1).
       - Never drop numbers or convert numbered headings into generic unnumbered paragraphs.
    2. UNIFORM SEMANTIC HEADING STRUCTURE:
       - Ensure all primary numbered questions, main topics, and major section titles use <h4> with their numbers intact (e.g. <h4>1. Title</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>, <h4>Theorem 2.1: Bolzano-Weierstrass</h4>).
       - NEVER use <h3> inside page content (h3 is reserved for the outer page divider).
       - Sub-headings, sub-methods, cases, or step headings MUST use <h5> (e.g. <h5>(a) Algebraic Method</h5>, <h5>Case 1: When \\( x \\ge 0 \\)</h5>, <h5>Step 1: Base Case</h5>).
       - NEVER split a number into a <p> tag before an <h4> (e.g. fix <p>24.</p><h4>Title</h4> into <h4>24. Title</h4>).
    3. NO BOXES OR CALLOUT CONTAINERS:
       - Remove all colored callout containers (<div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">).
       - Unwrap their content into clean standard semantic HTML: <h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>.
       - Use inline bold labeling for definitions/notes/solutions: <p><strong>Definition 1:</strong> ...</p>, <p><strong>Solution:</strong> ...</p>.
    4. ORDERED & UNORDERED LISTS:
       - For sequential steps, algorithms, or numbered points, use <ol><li>...</li></ol>.
       - For bullet points, use <ul><li>...</li></ul>.
    5. PARAGRAPH WRAPPING: Ensure every block of explanatory text is enclosed in a <p> tag.
    6. MATH DELIMITERS: Ensure all math uses MathJax \\( inline \\) and \\[ display \\]. NEVER use single or double dollar signs.
    7. PRESERVE DIAGRAMS: Do NOT remove or modify <diagram-placeholder> tags. Ensure their 'id' and 'alt' attributes remain intact.
    8. UNBOXED NOTES & REMARKS:
       - Ensure annotations, notes, and margin remarks flow naturally as standard <p> text with bold labels (e.g. <p><strong>Note:</strong> ...</p>).
       - Do NOT use <aside> or arbitrary callout boxes.
    
    INSTRUCTIONS:
    - Return ONLY the cleaned HTML.
    - Do not include markdown code blocks or explanations.
  `;

  try {
    const response = await generateContentWithRetry({
      contents: [{ parts: [{ text: prompt }] }]
    }, requestOptions);
    const result = (response.text || '').replace(/```html|```/g, '').trim();
    return normalizeHtmlStructure(result);
  } catch (err) {
    // Cancellation must propagate so the run can stop; other cleanup failures fall back to the draft
    if (isAbortError(err)) throw err;
    console.error('Cleanup error:', err);
    return normalizeHtmlStructure(html);
  }
};

const autoDetectDiagrams = async (imageBase64: string, requestOptions: RequestOptions = {}): Promise<ManualSelection[]> => {
  const prompt = `
    Analyze this handwritten lecture notes page and identify ONLY substantial standalone diagrams, graphs, illustrations, or figures.

    EXCLUSION RULES (CRITICAL):
    - DO NOT detect handwritten annotations, margin notes, student remarks, teacher remarks, corrections, stamps, or student marginalia.
    - DO NOT detect handwriting or handwritten text callouts as diagrams.
    - DO NOT detect arrows pointing to text words, pointer arrows, underlines under sentences, bracket markings around formulas, or circles drawn around text.
    - DO NOT detect small inline arrows (e.g. ->, =>, ↑, ↓), minus signs, fraction bars, underlines, or isolated math symbols.
    - DO NOT detect bullet points, single letters, page numbers, simple boxed words, or individual math equations.
    - If something consists of handwritten words, teacher comments, or corrections to existing text, it is an ANNOTATION and MUST be completely ignored during diagram detection.

    INCLUSION RULES:
    - Complete coordinate graphs with axes, data curves, and labels.
    - Standalone drawings, sketches, geometric figures, and physical illustrations.
    - Flowcharts and process block diagrams (GROUP the entire flowchart with all connected boxes and arrows into ONE unified bounding box).
    - Chemical molecular structures and circuit schematics.
    - Hand-drawn data tables and matrix diagrams.

    GROUPING MANDATE:
    - If a visual element contains multiple connected parts (e.g. arrows connecting nodes in a flowchart, or a diagram with a caption/title), encompass the ENTIRE visual assembly in ONE single bounding box [ymin, xmin, ymax, xmax].
    - NEVER crop individual arrows, margin text, or individual words of an annotation.

    Return ONLY a JSON array of objects with 'box_2d' property in normalized coordinates (0-1000).
    Example: [{"box_2d": [100, 200, 300, 400]}]
  `;

  try {
    const response = await generateContentWithRetry({
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "image/jpeg", data: imageBase64 } }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json"
      }
    }, requestOptions);
    let data = safeJsonParse<any[]>(response.text, []);
    if (!Array.isArray(data)) data = [];

    // Filter out micro-crops and thin line annotations (e.g. underlines, margin brackets, pointer arrows)
    const MIN_DIMENSION = 40; // ~4.0% of page width/height
    const MIN_AREA = 2500; // ~0.25% total page area

    const validBoxes = data.filter((item: any) => {
      if (!item.box_2d || !Array.isArray(item.box_2d) || item.box_2d.length < 4) return false;
      const [ymin, xmin, ymax, xmax] = item.box_2d;
      const height = Math.abs(ymax - ymin);
      const width = Math.abs(xmax - xmin);
      const area = height * width;

      // Must meet minimum height/width and area
      if (height < MIN_DIMENSION && width < MIN_DIMENSION) return false;
      if (area < MIN_AREA) return false;

      // Filter out thin lines (e.g. underlines, strikethroughs, or margin bracket bars)
      if (height < 25 || width < 25) return false;

      // Filter out extreme aspect ratios typical of sentence underlines or margin lines
      const aspectRatio = width / Math.max(1, height);
      if (aspectRatio > 8 || aspectRatio < 0.12) return false;

      return true;
    }).map((item: any) => item.box_2d as number[]);

    // Merge overlapping or near-adjacent boxes to keep multi-part flowcharts/diagrams intact
    const mergedBoxes: number[][] = [];
    for (const box of validBoxes) {
      let [ymin1, xmin1, ymax1, xmax1] = box;
      let merged = false;
      for (let i = 0; i < mergedBoxes.length; i++) {
        const [ymin2, xmin2, ymax2, xmax2] = mergedBoxes[i];
        const PADDING = 25; // 2.5% padding distance for proximity merge
        const xOverlap = Math.max(0, Math.min(xmax1, xmax2) - Math.max(xmin1, xmin2) + PADDING);
        const yOverlap = Math.max(0, Math.min(ymax1, ymax2) - Math.max(ymin1, ymin2) + PADDING);

        if (xOverlap > 0 && yOverlap > 0) {
          mergedBoxes[i] = [
            Math.min(ymin1, ymin2),
            Math.min(xmin1, xmin2),
            Math.max(ymax1, ymax2),
            Math.max(xmax1, xmax2)
          ];
          merged = true;
          break;
        }
      }
      if (!merged) {
        mergedBoxes.push([ymin1, xmin1, ymax1, xmax1]);
      }
    }

    return mergedBoxes.map((box: number[]) => ({
      id: Math.random().toString(36).substr(2, 9),
      bounds: {
        ymin: box[0],
        xmin: box[1],
        ymax: box[2],
        xmax: box[3]
      },
      points: []
    }));
  } catch (err) {
    console.error('Auto-detect error:', err);
    throw err;
  }
};

const getTemplateCss = (options: StylingOptions) => `
    :root {
        --primary-color: ${options.primaryColor};
        --content-max-width: ${options.contentMaxWidth};
    }

    body {
        font-family: ${options.fontFamily};
        line-height: ${options.lineHeight};
        font-size: ${options.fontSize};
        margin: 0;
        padding: 0;
        background-color: #f8f9fa;
        color: #212529;
        min-height: 100vh;
    }

    .main-wrapper {
        width: 100%;
        min-height: 100vh;
        display: flex;
        flex-direction: column;
    }

    main {
        max-width: var(--content-max-width);
        margin: 0 auto;
        padding: 60px 40px;
        background-color: white;
        box-shadow: 0 0 20px rgba(0,0,0,0.05);
        min-height: 100vh;
        width: 100%;
        box-sizing: border-box;
    }

    .doc-header {
        margin-bottom: 50px;
        padding-bottom: 30px;
        border-bottom: 2px solid #eee;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
    }

    .download-original-btn {
        background-color: var(--primary-color);
        color: white;
        padding: 10px 20px;
        border-radius: 8px;
        text-decoration: none;
        font-weight: 600;
        font-size: 0.9rem;
        transition: all 0.2s ease;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        border: none;
        cursor: pointer;
    }

    .download-original-btn:hover {
        background-color: #2980b9;
        transform: translateY(-2px);
        box-shadow: 0 4px 12px rgba(52, 152, 219, 0.3);
    }

    .doc-title {
        font-size: 2.5rem;
        color: #2c3e50;
        margin: 0;
        line-height: 1.2;
    }

    @media (max-width: 1024px) {
        main {
            padding: 30px 20px;
        }
    }
    
    h3 { 
        color: #1e293b; 
        border-bottom: 2px solid var(--primary-color); 
        padding-bottom: 8px;
        margin-top: 35px;
        margin-bottom: 15px;
        font-size: 1.4em;
        font-weight: 700;
    }
    h4 { 
        color: #1e293b; 
        border-left: 4px solid var(--primary-color);
        padding-left: 14px;
        margin-top: 30px;
        margin-bottom: 14px;
        font-size: 1.22em;
        font-weight: 700;
        line-height: 1.45;
    }
    h5 { 
        color: #334155; 
        border-left: 2px solid #94a3b8;
        padding-left: 10px;
        font-size: 1.08em;
        font-weight: 600;
        margin-top: 22px;
        margin-bottom: 10px;
        line-height: 1.4;
    }
    h6 {
        color: #475569;
        font-size: 1em;
        font-weight: 600;
        font-style: italic;
        margin-top: 16px;
        margin-bottom: 8px;
    }
    
    p {
        margin: 12px 0;
        line-height: 1.7;
        color: #334155;
    }

    ul, ol {
        margin: 12px 0 12px 28px;
        padding: 0;
        color: #334155;
        line-height: 1.7;
    }

    li {
        margin-bottom: 8px;
        padding-left: 4px;
    }

    ol ol, ul ol {
        list-style-type: lower-alpha;
        margin-top: 6px;
        margin-bottom: 6px;
    }

    ol ol ol, ul ol ol {
        list-style-type: lower-roman;
    }

    blockquote {
        border-left: 3px solid #cbd5e1;
        padding: 8px 16px;
        margin: 16px 0;
        color: #475569;
        font-style: italic;
        background-color: #f8fafc;
        border-radius: 0 4px 4px 0;
    }

    /* Unboxed reset styles for backward compatibility - no colored border boxes */
    .definition, .theorem, .example, .important, .warning, .steps, .solution {
        background: transparent;
        border: none;
        padding: 0;
        margin: 10px 0;
        border-radius: 0;
    }

    .side-by-side-container {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 40px;
        margin-bottom: 60px;
        align-items: start;
    }

    .side-by-side-image {
        position: sticky;
        top: 20px;
    }

    .side-by-side-image img {
        width: 100%;
        height: auto;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }

    @media (max-width: 768px) {
        .side-by-side-container {
            grid-template-columns: 1fr;
            gap: 20px;
        }
        .side-by-side-image {
            position: static;
        }
    }
    
    .visual-desc {
        background-color: #f8fafc;
        padding: 12px 16px;
        border-left: 3px solid #64748b;
        font-style: italic;
        margin: 16px 0;
        border-radius: 0 4px 4px 0;
        font-size: 0.9em;
        color: #475569;
    }

    .inline-diagram-container { margin: 35px 0; text-align: center; }
    .inline-diagram-container img { display: block; margin: 0 auto; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; max-width: 100%; height: auto; }
    .inline-diagram-caption { margin-top: 10px; font-size: 0.88em; color: #64748b; font-style: italic; font-weight: 500; }
    
    .page-content {
        background-color: white;
        padding: 20px;
        border-radius: 8px;
        margin: 20px 0;
    }

    figure {
        margin: 20px 0;
        text-align: center;
    }

    figure img {
        border: 2px solid #dee2e6;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        max-width: 100%;
        height: auto;
        border-radius: 4px;
    }

    figcaption {
        margin-top: 10px;
        font-size: 0.9em;
        color: #6c757d;
    }

    hr {
        margin: 40px 0;
        border: none;
        border-top: 2px solid var(--primary-color);
    }
    
    table {
        border-collapse: collapse;
        width: 100%;
        margin: 15px 0;
    }
    th, td {
        border: 1px solid #dee2e6;
        padding: 12px;
        text-align: left;
    }
    th {
        background-color: #e9ecef;
        font-weight: bold;
    }
    tr:nth-child(even) {
        background-color: #f8f9fa;
    }
`;

const LiveStreamingPreview = ({
  html,
  isComplete
}: {
  html: string;
  isComplete: boolean;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const timer = setTimeout(() => {
      // @ts-ignore
      if (window.MathJax && window.MathJax.typesetPromise && containerRef.current) {
        // @ts-ignore
        window.MathJax.typesetPromise([containerRef.current]).catch(() => { });
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [html]);

  const sanitized = sanitizeHtml(html.replace(/```html|```/g, '').trim());

  return (
    <div className="relative font-sans text-stone-200 text-sm leading-relaxed space-y-3">
      {sanitized ? (
        <div
          ref={containerRef}
          dangerouslySetInnerHTML={{ __html: sanitized }}
          className="prose prose-invert max-w-none text-stone-200 [&_h4]:text-lg [&_h4]:font-black [&_h4]:text-emerald-400 [&_h4]:mt-4 [&_h4]:mb-2 [&_h5]:text-sm [&_h5]:font-bold [&_h5]:text-stone-300 [&_h5]:mt-3 [&_h5]:mb-1 [&_p]:text-stone-300 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:text-stone-300 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-white/10 [&_th]:p-2 [&_td]:border [&_td]:border-white/10 [&_td]:p-2"
        />
      ) : (
        <div className="flex items-center gap-3 text-stone-400 italic py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Awaiting first stream tokens...</span>
        </div>
      )}
      {!isComplete && sanitized && (
        <span className="inline-block w-2.5 h-4 bg-emerald-400 animate-pulse ml-1 align-middle rounded-sm shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
      )}
    </div>
  );
};

export default function App() {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCleaningUp, setIsCleaningUp] = useState(false);
  const [processingPhase, setProcessingPhase] = useState<'reading' | 'detecting' | 'converting' | 'cleaning'>('reading');
  const [isTypesetting, setIsTypesetting] = useState(false);
  const [step, setStep] = useState<'upload' | 'select' | 'processing' | 'results'>('upload');
  const [previews, setPreviews] = useState<PagePreview[]>([]);
  const [manualSelections, setManualSelections] = useState<Record<number, ManualSelection[]>>({});
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<PageResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [conversionMode, setConversionMode] = useState<'transcription' | 'inline-diagrams' | 'side-by-side'>('inline-diagrams');
  const [diagramDetectionMode, setDiagramDetectionMode] = useState<'manual' | 'auto'>('auto');
  const [noteLayoutFormat, setNoteLayoutFormat] = useState<'continuous' | 'paginated'>('continuous');
  const [customizeSubMode, setCustomizeSubMode] = useState<'inline' | 'notes'>('inline');
  const [originalFileBase64, setOriginalFileBase64] = useState<string | null>(null);
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalFileName, setOriginalFileName] = useState<string>('original_notes.pdf');
  const [customFileName, setCustomFileName] = useState<string>('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<number | null>(null);
  const [pageRequestingChanges, setPageRequestingChanges] = useState<number | null>(null);
  const [editingHtml, setEditingHtml] = useState<string>('');
  const [isEditingModalOpen, setIsEditingModalOpen] = useState<boolean>(false);
  const [showFullPreview, setShowFullPreview] = useState<boolean>(false);
  const [showStylingPanel, setShowStylingPanel] = useState<boolean>(false);
  const [showDocumentation, setShowDocumentation] = useState<boolean>(false);
  const [stylingOptions, setStylingOptions] = useState<StylingOptions>({
    primaryColor: '#0c0d0d',
    fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    contentMaxWidth: '1100px',
    lineHeight: '1.6',
    fontSize: '16px',
  });
  const [modalViewMode, setModalViewMode] = useState<'editor' | 'preview' | 'split'>('split');
  const [isGeminiLive, setIsGeminiLive] = useState<boolean>(true);
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.1-flash-lite');
  const [speedPreset, setSpeedPreset] = useState<'turbo' | 'quality'>('turbo');
  const [streamingTexts, setStreamingTexts] = useState<Record<number, string>>({});
  const [activeStreamingPage, setActiveStreamingPage] = useState<number>(1);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [processingStreamTab, setProcessingStreamTab] = useState<'rendered' | 'raw'>('rendered');
  const modalPreviewRef = useRef<HTMLDivElement>(null);
  // Per-page diagram detection failures (page still converts, with no diagram selections)
  const [detectionWarnings, setDetectionWarnings] = useState<Record<number, string>>({});
  const detectionWarningsRef = useRef<Record<number, string>>({});
  // Backoff currently in progress ("Waiting 12 s…"), set from the retry helpers' onWait callback
  const [waitInfo, setWaitInfo] = useState<{ until: number; attempt: number } | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  // One AbortController per run (conversion, auto-detect, apply-changes)
  const runControllerRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<PageResult[]>([]);

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  const beginRun = (): AbortController => {
    runControllerRef.current?.abort();
    const controller = new AbortController();
    runControllerRef.current = controller;
    setIsStopping(false);
    setWaitInfo(null);
    return controller;
  };

  const endRun = (controller: AbortController) => {
    if (runControllerRef.current === controller) {
      runControllerRef.current = null;
    }
    setWaitInfo(null);
    setIsStopping(false);
  };

  const handleStop = () => {
    if (runControllerRef.current && !runControllerRef.current.signal.aborted) {
      setIsStopping(true);
      runControllerRef.current.abort();
    }
  };

  const makeRequestOptions = (signal: AbortSignal): RequestOptions => ({
    signal,
    onWait: (seconds, attempt) => {
      setWaitInfo({ until: Date.now() + seconds * 1000, attempt });
    },
  });

  const waitRemainingSeconds = waitInfo ? Math.max(0, Math.ceil((waitInfo.until - Date.now()) / 1000)) : 0;

  // Visible Stop control for any running conversion / detection / edit
  const renderStopButton = (label = 'Stop') => (
    <button
      type="button"
      onClick={handleStop}
      disabled={isStopping}
      aria-label={isStopping ? 'Stopping the current run' : `${label} the current run`}
      className="flex items-center gap-2 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-60 text-red-300 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border border-red-500/30 transition-all"
    >
      {isStopping ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Square className="w-3 h-3 fill-red-300" aria-hidden="true" />}
      {isStopping ? 'Stopping…' : label}
    </button>
  );

  // "Waiting 12 s…" while a rate-limit / overload backoff is in progress
  const renderWaitNotice = () => (
    waitInfo && waitRemainingSeconds > 0 ? (
      <span role="status" className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-full">
        <Clock className="w-3 h-3" aria-hidden="true" />
        Waiting {waitRemainingSeconds} s… (retry {waitInfo.attempt})
      </span>
    ) : null
  );

  useEffect(() => {
    setActiveSelectedModel(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    let timer: any = null;
    if (isProcessing) {
      timer = setInterval(() => {
        setElapsedSeconds(prev => prev + 1);
      }, 1000);
    } else {
      if (timer) clearInterval(timer);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isProcessing]);

  useEffect(() => {
    fetch('/api/gemini/status')
      .then(async (res) => {
        if (!res.ok) return { live: false };
        const text = await res.text();
        return safeJsonParse<{ live?: boolean }>(text, { live: false });
      })
      .then((data) => {
        setIsGeminiLive(Boolean(data?.live));
      })
      .catch(() => {
        setIsGeminiLive(false);
      });
  }, []);

  const renderMathInModal = () => {
    // @ts-ignore
    if (window.MathJax && window.MathJax.typesetPromise && modalPreviewRef.current) {
      setIsTypesetting(true);
      // @ts-ignore
      window.MathJax.typesetPromise([modalPreviewRef.current]).finally(() => {
        setIsTypesetting(false);
      });
    }
  };
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Returns the merged selections, or null when the run was stopped by the user.
  // A page whose detection fails gets no selections plus a warning instead of aborting the run.
  const handleAutoDetectAll = async (targetPreviews?: PagePreview[]): Promise<Record<number, ManualSelection[]> | null> => {
    const activePreviews = targetPreviews || previews;
    if (activePreviews.length === 0) return {};

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    setIsProcessing(true);
    setProcessingPhase('detecting');
    setProgress({ current: 0, total: activePreviews.length });

    // A fresh upload (targetPreviews given) must not inherit selections from a previous document
    const newManualSelections: Record<number, ManualSelection[]> = targetPreviews ? {} : { ...manualSelections };
    const newWarnings: Record<number, string> = targetPreviews ? {} : { ...detectionWarningsRef.current };

    try {
      const CONCURRENCY_LIMIT = 2;
      let completedCount = 0;

      const detectSinglePage = async (preview: PagePreview) => {
        try {
          // Compress image for detection to optimize speed and precision
          const compressed = await compressImage(
            preview.imageBase64,
            1600,
            0.75
          );
          const imageBase64 = compressed.split(',')[1];

          const detections = await autoDetectDiagrams(imageBase64, requestOptions);
          newManualSelections[preview.pageNumber] = detections;
          delete newWarnings[preview.pageNumber];
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // stopped: leave this page untouched
          console.error(`Auto-detection failed for page ${preview.pageNumber}:`, err);
          newManualSelections[preview.pageNumber] = [];
          newWarnings[preview.pageNumber] = formatErrorMessage(err, 'Diagram detection failed for this page.');
        }
        completedCount++;
        setProgress({ current: completedCount, total: activePreviews.length });
      };

      for (let i = 0; i < activePreviews.length; i += CONCURRENCY_LIMIT) {
        if (signal.aborted) break;
        const batch = activePreviews.slice(i, i + CONCURRENCY_LIMIT);
        await Promise.all(batch.map(preview => detectSinglePage(preview)));
        if (i + CONCURRENCY_LIMIT < activePreviews.length) {
          await delay(350, signal).catch(() => { }); // Pacing delay to avoid rate limit spikes
        }
      }

      // Keep whatever finished, even when stopped part-way
      setManualSelections(newManualSelections);
      detectionWarningsRef.current = newWarnings;
      setDetectionWarnings(newWarnings);

      const failedCount = activePreviews.filter(p => newWarnings[p.pageNumber]).length;
      if (!signal.aborted && failedCount === activePreviews.length) {
        setError(`Auto-detection failed on every page: ${newWarnings[activePreviews[0].pageNumber]} You can select diagrams manually.`);
      }

      return signal.aborted ? null : newManualSelections;
    } finally {
      setIsProcessing(false);
      endRun(controller);
    }
  };

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      console.error('Global error caught:', event.error || event.message);
      if (event.message === 'Script error.') {
        console.warn('A cross-origin script error occurred. Check CORS headers on external scripts.');
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  // Load MathJax for the preview
  useEffect(() => {
    // Set configuration BEFORE loading the script
    if (!window.MathJax || !window.MathJax.version) {
      window.MathJax = {
        tex: {
          inlineMath: [['\\(', '\\)']],
          displayMath: [['\\[', '\\]']]
        },
        options: {
          enableAssistiveMml: true
        },
        startup: {
          typeset: false // We'll handle typeset manually
        }
      };
    }

    const scriptId = 'mathjax-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml-full.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      document.head.appendChild(script);
    }

    return () => {
      // We generally don't want to remove MathJax once loaded as it's a heavy library
      // and removing it might leave the window object in a broken state
    };
  }, []);

  // Re-typeset MathJax when results or viewMode changes
  useEffect(() => {
    if (results.length > 0 && viewMode === 'preview') {
      // @ts-ignore
      if (window.MathJax && window.MathJax.typesetPromise) {
        setIsTypesetting(true);
        // @ts-ignore
        window.MathJax.typesetPromise().finally(() => {
          setIsTypesetting(false);
        });
      }
    }
  }, [results, viewMode]);

  const processFile = async (file: File) => {
    if (file.type !== 'application/pdf') {
      setError('Please upload a PDF file.');
      return;
    }

    setIsProcessing(true);
    setStep('processing');
    setProcessingPhase('reading');
    setError(null);
    setResults([]);
    setManualSelections({});
    detectionWarningsRef.current = {};
    setDetectionWarnings({});
    setOriginalFileName(file.name);
    setOriginalFile(file);

    // Store original file as base64 for embedding in the final HTML
    const reader = new FileReader();
    reader.onload = (e) => {
      const base64 = e.target?.result as string;
      setOriginalFileBase64(base64);
    };
    reader.readAsDataURL(file);

    try {
      const arrayBuffer = await file.arrayBuffer();
      let pdf;
      try {
        pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      } catch (workerErr) {
        console.warn('Primary PDF worker initialization failed, attempting fallback worker:', workerErr);
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
        pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      }
      const totalPages = pdf.numPages;
      setProgress({ current: 0, total: totalPages });

      const pagePreviews: PagePreview[] = [];
      for (let i = 1; i <= totalPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 2.0 });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        // @ts-ignore - pdfjs-dist types can be tricky between versions
        await page.render({ canvasContext: context!, viewport }).promise;

        pagePreviews.push({
          pageNumber: i,
          imageBase64: canvas.toDataURL('image/png'),
          width: viewport.width,
          height: viewport.height
        });
        setProgress({ current: i, total: totalPages });
      }

      setPreviews(pagePreviews);

      if (conversionMode === 'inline-diagrams') {
        if (diagramDetectionMode === 'auto') {
          try {
            const selections = await handleAutoDetectAll(pagePreviews);
            if (selections) {
              await startConversion(selections, pagePreviews);
            } else {
              // Stopped during detection: let the user review what was found so far
              setStep('select');
            }
          } catch (autoErr) {
            console.warn('Auto-detection error, remaining on select step:', autoErr);
            setStep('select');
          }
        } else {
          setStep('select');
        }
      } else {
        // Text only - skip review and go straight to conversion
        await startConversion({}, pagePreviews);
      }
    } catch (err) {
      console.error(err);
      setError('An error occurred while reading the PDF. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  // `onlyPages` re-runs just those pages (e.g. "Retry failed pages") and keeps every other result.
  const startConversion = async (
    providedSelections?: Record<number, ManualSelection[]>,
    providedPreviews?: PagePreview[],
    options: { onlyPages?: number[] } = {}
  ) => {
    const allPreviews = providedPreviews || previews;
    const onlyPages = options.onlyPages;
    const activePreviews = onlyPages
      ? allPreviews.filter(p => onlyPages.includes(p.pageNumber))
      : allPreviews;
    if (activePreviews.length === 0) return;

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    // Previous successful results: a page that fails on re-conversion keeps its old result.
    const previousByPage = new Map<number, PageResult>();
    for (const r of resultsRef.current) {
      if (r.status === 'ok') previousByPage.set(r.pageNumber, r);
    }
    const runResults = new Map<number, PageResult>();
    if (onlyPages) {
      for (const r of resultsRef.current) runResults.set(r.pageNumber, r);
    }
    const upsertResult = (result: PageResult) => {
      runResults.set(result.pageNumber, result);
      const sorted = Array.from(runResults.values()).sort((a, b) => a.pageNumber - b.pageNumber);
      resultsRef.current = sorted;
      setResults(sorted);
    };
    const settledPages = new Set<number>();

    setIsProcessing(true);
    setStep('processing');
    setProcessingPhase('converting');
    setError(null);
    if (!onlyPages) {
      setResults([]);
      resultsRef.current = [];
      setStreamingTexts({});
      setElapsedSeconds(0);
    }
    if (activePreviews[0]) {
      setActiveStreamingPage(activePreviews[0].pageNumber);
    }

    try {
      let completedCount = 0;
      const totalPages = activePreviews.length;
      setProgress({ current: 0, total: totalPages });

      const CONCURRENCY_LIMIT = speedPreset === 'turbo'
        ? (selectedModel === 'gemini-3.1-flash-lite' ? 3 : 2)
        : 2;

      const convertSinglePage = async (preview: PagePreview) => {
        const i = preview.pageNumber;
        const selections = (providedSelections || manualSelections)[i] || [];
        const pageWarnings: string[] = [];
        if (detectionWarningsRef.current[i]) {
          pageWarnings.push(`Diagram detection failed: ${detectionWarningsRef.current[i]}`);
        }

        // 4. Intelligent Caching check
        const cacheKey = `${preview.imageBase64.substring(0, 1000)}_${conversionMode}_${selections.length}_${speedPreset}`;
        if (resultCache.has(cacheKey)) {
          const cached = resultCache.get(cacheKey)!;
          setStreamingTexts(prev => ({ ...prev, [i]: cached.htmlContent }));
          upsertResult({ ...cached, status: 'ok' });
          settledPages.add(i);
          completedCount++;
          setProgress({ current: completedCount, total: totalPages });
          return;
        }

        // 1. Client-Side Image Compression (1200px in Turbo for max speed, 1600px in Quality)
        const maxWidth = speedPreset === 'turbo' ? 1200 : 1600;
        const quality = speedPreset === 'turbo' ? 0.80 : 0.85;
        const compressedBase64Full = await compressImage(
          preview.imageBase64,
          maxWidth,
          quality
        );
        const imageBase64 = compressedBase64Full.split(',')[1];

        const transcriptionPrompt = `
          Convert the attached handwritten lecture notes page into a WCAG 2.2 Level AA compliant, clean, semantic HTML document chunk.
          
          CRITICAL ACCURACY & CONTENT MANDATE:
          - Transcribe every word, formula, and symbol exactly as written.
          - Do NOT summarize, omit, rephrase, or add information that is not in the image.
          - Preserve all worked examples with step-by-step solutions exactly as written.
          
          NO BOXES OR CALLOUT CONTAINERS (STRICT MANDATE):
          - NEVER put content into colored boxes, card containers, or decorative wrappers.
          - DO NOT use <div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">, or any arbitrary wrapper divs.
          - All content MUST flow naturally using standard, unboxed semantic HTML tags: <h4>, <h5>, <p>, <ul>, <ol>, <li>, <blockquote>, <table>, <code>.
          - If a note is a definition, theorem, example, solution, or remark, present it as clean text with inline bold labeling (e.g. <p><strong>Definition:</strong> [text]</p>, <p><strong>Theorem [Name]:</strong> [statement]</p>, <p><strong>Example:</strong> [text]</p>).

          STRICT UNIFORM TEMPLATE & HEADING STRUCTURE (CONSISTENCY ACROSS ALL PAGES):
          - ALL numbered questions, primary topic titles, theorem headings, or major section markers MUST consistently use <h4> (e.g. <h4>1. What should I leave out of my formal proofs?</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>).
          - NEVER use <h3> inside the page content.
          - NEVER separate a number from its title (e.g. NEVER output <p>24.</p><h4>Title</h4>; ALWAYS write <h4>24. Title</h4>).
          - Use <h5> for sub-headings, sub-methods, or secondary step headings (e.g. <h5>Sequential Option:</h5>, <h5>\\( \\epsilon - \\delta \\) Option:</h5>).
          - Every paragraph or explanation MUST be wrapped in a <p>...</p> tag (never leave bare, unwrapped text).
          - For lists of items, use <ul><li>...</li></ul> or <ol><li>...</li></ol>.

          MATH RENDERING (EXTREMELY IMPORTANT):
          - Use proper MathJax delimiters: \\( inline math \\) and \\[ display math \\].
          - NEVER use single dollar signs ($) or double dollar signs ($$) for math.
          - If a formula is on its own line in the notes, use \\[ ... \\].
          - Ensure all mathematical symbols, sub/superscripts, integrals, Greek letters, and equations are captured with 100% LaTeX precision.

          VISUAL DESCRIPTIONS:
          - For any diagram, graph, or illustration where inline diagram crop is not used, provide a detailed description inside <div class="visual-desc"><strong>Visual Description:</strong> ...</div>.

          ANNOTATIONS & MARGIN NOTES (NATURAL UNBOXED FLOW):
          - If the notes contain handwritten annotations, margin comments, instructor remarks, student additions, or corrections:
            * Transcribe them naturally as inline text within standard <p> paragraphs.
            * Use bold inline labeling to clearly denote the note type (e.g. <p><strong>Note:</strong> [text]</p>, <p><strong>Margin Note:</strong> [text]</p>, <p><strong>Correction:</strong> [text]</p>, <p><strong>Instructor Remark:</strong> [text]</p>).
            * NEVER wrap notes in <aside> or colored callout containers.
            * Flow them naturally where they appear in the original notes.

          Return ONLY the clean HTML chunk. Do not include markdown code fences (\`\`\`html) or wrapper <div class="page-content">.
        `;

        const inlineDiagramsPrompt = `
          Convert the attached handwritten lecture notes page into a clean, WCAG 2.2 Level AA compliant semantic HTML document chunk with INLINE DIAGRAMS.
          
          CRITICAL ACCURACY & CONTENT MANDATE:
          - Transcribe every word, formula, and symbol exactly as written.
          - Do NOT summarize, omit, rephrase, or add information that is not in the image.
          - Preserve all worked examples with step-by-step solutions exactly as written.
          
          NO BOXES OR CALLOUT CONTAINERS (STRICT MANDATE):
          - NEVER put content into colored boxes, card containers, or decorative wrappers.
          - DO NOT use <div class="definition">, <div class="theorem">, <div class="example">, <div class="important">, <div class="warning">, <div class="solution">, <div class="steps">, or any arbitrary wrapper divs.
          - All content MUST flow naturally using standard, unboxed semantic HTML tags: <h4>, <h5>, <p>, <ul>, <ol>, <li>, <blockquote>, <table>, <code>.
          - If a note is a definition, theorem, example, solution, or remark, present it as clean text with inline bold labeling (e.g. <p><strong>Definition:</strong> [text]</p>, <p><strong>Theorem [Name]:</strong> [statement]</p>, <p><strong>Example:</strong> [text]</p>).

          STRICT UNIFORM TEMPLATE & HEADING STRUCTURE (CONSISTENCY ACROSS ALL PAGES):
          - ALL numbered questions, primary topic titles, theorem headings, or major section markers MUST consistently use <h4> (e.g. <h4>1. What should I leave out of my formal proofs?</h4>, <h4>5. How do I prove something is a sup?</h4>, <h4>24. What is Cauchyness good for?</h4>).
          - NEVER use <h3> inside the page content.
          - NEVER separate a number from its title (e.g. NEVER output <p>24.</p><h4>Title</h4>; ALWAYS write <h4>24. Title</h4>).
          - Use <h5> for sub-headings, sub-methods, or secondary step headings (e.g. <h5>Sequential Option:</h5>, <h5>\\( \\epsilon - \\delta \\) Option:</h5>).
          - Every paragraph or explanation MUST be wrapped in a <p>...</p> tag (never leave bare, unwrapped text).
          - For lists of items, use <ul><li>...</li></ul> or <ol><li>...</li></ol>.

          MATH RENDERING (EXTREMELY IMPORTANT):
          - Use proper MathJax delimiters: \\( inline math \\) and \\[ display math \\].
          - NEVER use single dollar signs ($) or double dollar signs ($$) for math.
          - If a formula is on its own line in the notes, use \\[ ... \\].
          - Ensure all mathematical symbols, sub/superscripts, integrals, Greek letters, and equations are captured with 100% LaTeX precision.

          ANNOTATIONS & MARGIN NOTES (NATURAL UNBOXED FLOW):
          - If the notes contain handwritten annotations, margin comments, instructor remarks, student additions, or corrections:
            * Transcribe them naturally as inline text within standard <p> paragraphs.
            * Use bold inline labeling to clearly denote the note type (e.g. <p><strong>Note:</strong> [text]</p>, <p><strong>Margin Note:</strong> [text]</p>, <p><strong>Correction:</strong> [text]</p>, <p><strong>Instructor Remark:</strong> [text]</p>).
            * NEVER wrap notes in <aside> or colored callout containers.
            * Flow them naturally where they appear in the original notes.

          DIAGRAM PLACEMENT (MANDATORY): 
          I have manually identified ${selections.length} diagrams on this page at the following normalized coordinates [ymin, xmin, ymax, xmax] (0-1000):
          ${selections.map((s, idx) => `diag-${idx}: [${s.bounds.ymin}, ${s.bounds.xmin}, ${s.bounds.ymax}, ${s.bounds.xmax}] ${s.alt ? `(User Provided Alt: ${s.alt})` : ''}`).join('\n')}

          DIAGRAMS VS ANNOTATIONS MANDATE:
          - Only crop and place <diagram-placeholder> for the identified diagrams (graphs, plots, sketches, flowcharts).
          - Handwritten text, margin notes, callout arrows, and instructor remarks are ANNOTATIONS, NOT diagrams, and MUST be transcribed as standard inline text.

          In the HTML output, you MUST place a special tag <diagram-placeholder id="diag-N" ymin="Y1" xmin="X1" ymax="Y2" xmax="X2" alt="Detailed description of the diagram"></diagram-placeholder> exactly where each diagram appears in the notes.
          Use the IDs provided (diag-0, diag-1, etc.) and the coordinates I gave you.
          
          ALT TEXT GUIDELINES (CRITICAL FOR ACCESSIBILITY):
          - MANDATORY: The 'alt' attribute MUST NOT be empty. You MUST provide a comprehensive, high-fidelity description for every diagram.
          - If a 'User Provided Alt' is given, use it as a starting point but expand it into a full technical description.
          - If NO 'User Provided Alt' is given, generate a complete description from scratch based on the visual content explaining axes, trends, labels, formulas, and connections.
          - Do NOT create a separate <div class="visual-desc"> for diagrams with a <diagram-placeholder>; the description belongs in the 'alt' attribute.

          Return ONLY the clean HTML chunk. Do not include markdown code fences (\`\`\`html) or wrapper <div class="page-content">.
        `;

        const prompt = (conversionMode === 'transcription' || conversionMode === 'side-by-side') ? transcriptionPrompt : inlineDiagramsPrompt;

        const response = await streamContentWithReader({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType: "image/jpeg", data: imageBase64 } }
              ]
            }
          ]
        }, (accumulated) => {
          setStreamingTexts(prev => ({
            ...prev,
            [i]: accumulated
          }));
        }, { ...requestOptions, stopWhen: isLooping, stopCheckEveryChars: 1000 });

        let rawText = response.text || '';
        // Repetition loop: the stream was cut early (or ended looping); keep the useful prefix.
        if (response.stoppedEarly || isLooping(rawText)) {
          rawText = trimRepetition(rawText);
          pageWarnings.push('The model started repeating itself; the repeated output was trimmed. Please check the end of this page.');
        }

        let cleanedHtml = rawText.replace(/```html|```/g, '').trim();
        cleanedHtml = normalizeHtmlStructure(cleanedHtml);
        const diagrams: DiagramData[] = [];

        // If in inline-diagrams mode, process placeholders and crop images
        if (conversionMode === 'inline-diagrams') {
          const parser = new DOMParser();
          const doc = parser.parseFromString(cleanedHtml, 'text/html');
          const placeholders = Array.from(doc.querySelectorAll('diagram-placeholder'));

          const mainCanvas = document.createElement('canvas');
          const mainCtx = mainCanvas.getContext('2d');
          const img = new Image();
          img.src = preview.imageBase64;
          await new Promise(resolve => img.onload = resolve);
          mainCanvas.width = img.width;
          mainCanvas.height = img.height;
          mainCtx?.drawImage(img, 0, 0);

          // Crop one selection out of the page image and register it as a diagram
          const cropSelection = (
            placeholder: Element,
            selection: ManualSelection,
            alt: string,
            needsReview: boolean
          ) => {
            const { xmin, ymin, xmax, ymax } = selection.bounds;
            const id = `diag-${Math.random().toString(36).substr(2, 9)}`;

            const cropCanvas = document.createElement('canvas');
            const cropCtx = cropCanvas.getContext('2d');

            const sourceX = (xmin / 1000) * mainCanvas.width;
            const sourceY = (ymin / 1000) * mainCanvas.height;
            const sourceWidth = ((xmax - xmin) / 1000) * mainCanvas.width;
            const sourceHeight = ((ymax - ymin) / 1000) * mainCanvas.height;

            cropCanvas.width = sourceWidth;
            cropCanvas.height = sourceHeight;

            if (!cropCtx) {
              placeholder.remove();
              return;
            }
            cropCtx.drawImage(
              mainCanvas,
              sourceX, sourceY, sourceWidth, sourceHeight,
              0, 0, sourceWidth, sourceHeight
            );

            const croppedBase64 = cropCanvas.toDataURL('image/png');

            diagrams.push({
              id,
              originalBase64: croppedBase64,
              editedBase64: croppedBase64,
              alt,
              width: 100,
              ...(needsReview ? { needsReview: true } : {})
            });

            placeholder.setAttribute('id', id);
          };

          // Index of the top-level block (child of <body>) that holds each placeholder
          const topLevelBlocks = Array.from(doc.body.children);
          const blockIndexOf = (el: Element): number => {
            let node: Element | null = el;
            while (node && node.parentElement && node.parentElement !== doc.body) {
              node = node.parentElement;
            }
            const idx = node ? topLevelBlocks.indexOf(node) : -1;
            return idx >= 0 ? idx : topLevelBlocks.length;
          };

          const reconciliation = reconcilePlaceholders(
            placeholders.map(ph => ({ id: ph.getAttribute('id'), blockIndex: blockIndexOf(ph) })),
            selections,
            topLevelBlocks.length
          );

          // (a) Selections the model skipped: insert a placeholder near its vertical position.
          // Done first, while every block in the snapshot is still attached to the document.
          for (const insert of reconciliation.inserts) {
            const selection = selections[insert.selectionIndex];
            const el = doc.createElement('diagram-placeholder');
            doc.body.insertBefore(el, topLevelBlocks[insert.beforeBlock] ?? null);
            cropSelection(el, selection, selection.alt || DEFAULT_DIAGRAM_ALT, true);
          }
          if (reconciliation.inserts.length > 0) {
            const n = reconciliation.inserts.length;
            pageWarnings.push(`${n} diagram${n === 1 ? ' was' : 's were'} not placed by the model and ${n === 1 ? 'was' : 'were'} inserted automatically. Please check the position and description.`);
          }

          // (b) unknown ids and (c) duplicates are dropped; the rest are cropped in place
          placeholders.forEach((placeholder, idx) => {
            const decision = reconciliation.decisions[idx];
            if (decision.action === 'remove') {
              placeholder.remove();
              return;
            }
            const selection = selections[decision.selectionIndex];
            // Check both alt attribute and inner text for the description
            const altAttr = placeholder.getAttribute('alt');
            const innerText = placeholder.textContent?.trim();
            const alt = altAttr || innerText || selection.alt || DEFAULT_DIAGRAM_ALT;
            cropSelection(placeholder, selection, alt, false);
          });
          cleanedHtml = doc.body.innerHTML;
        }

        // 3. Concurrent WCAG Cleanup & Normalization
        // In Turbo mode, skip the redundant 2nd pass because the single-pass prompt enforces WCAG AA
        // and normalizeHtmlStructure repairs tag hierarchy instantaneously.
        if (speedPreset === 'quality') {
          const issues = checkAccessibility(cleanedHtml);
          if (issues.length > 0) {
            setProcessingPhase('cleaning');
            cleanedHtml = await runWcagCleanup(cleanedHtml, i, requestOptions);
            setProcessingPhase('converting');
          }
        }
        cleanedHtml = normalizeHtmlStructure(cleanedHtml);

        const accessibilityIssues = checkAccessibility(cleanedHtml);

        const result: PageResult = {
          pageNumber: i,
          imageBase64: preview.imageBase64,
          htmlContent: cleanedHtml,
          accessibilityIssues,
          diagrams,
          status: 'ok',
          ...(pageWarnings.length > 0 ? { warnings: pageWarnings } : {})
        };

        // 4. Update Cache & Streaming Text (results with warnings are not cached so a re-run can do better)
        if (pageWarnings.length === 0) {
          resultCache.set(cacheKey, result);
        }
        setStreamingTexts(prev => ({ ...prev, [i]: cleanedHtml }));

        // 2. Streaming Results (Incremental UI)
        upsertResult(result);
        settledPages.add(i);
        completedCount++;
        setProgress({ current: completedCount, total: totalPages });
      };

      // Per-page failure isolation: one bad page never aborts the rest of the run
      const processSinglePage = async (preview: PagePreview) => {
        const i = preview.pageNumber;
        try {
          await convertSinglePage(preview);
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // handled after the loop as "cancelled"
          console.error(`Conversion failed for page ${i}:`, err);
          const message = formatErrorMessage(err, 'This page could not be converted.');
          const previous = previousByPage.get(i);
          if (previous) {
            const otherWarnings = (previous.warnings || []).filter(w => !w.startsWith('Re-conversion failed'));
            upsertResult({
              ...previous,
              warnings: [...otherWarnings, `Re-conversion failed, showing the previous result: ${message}`]
            });
          } else {
            upsertResult({
              pageNumber: i,
              imageBase64: preview.imageBase64,
              htmlContent: '',
              accessibilityIssues: [],
              diagrams: [],
              status: 'error',
              error: message
            });
          }
          settledPages.add(i);
          completedCount++;
          setProgress({ current: completedCount, total: totalPages });
        }
      };

      for (let i = 0; i < activePreviews.length; i += CONCURRENCY_LIMIT) {
        if (signal.aborted) break;
        const batch = activePreviews.slice(i, i + CONCURRENCY_LIMIT);
        await Promise.all(batch.map(p => processSinglePage(p)));
        if (i + CONCURRENCY_LIMIT < activePreviews.length) {
          await delay(350, signal).catch(() => { }); // Pacing delay to avoid rate limit spikes
        }
      }

      // Stopped: pages that never finished are "cancelled" (or keep their previous result)
      if (signal.aborted) {
        for (const preview of activePreviews) {
          if (settledPages.has(preview.pageNumber)) continue;
          const previous = previousByPage.get(preview.pageNumber);
          upsertResult(previous ?? {
            pageNumber: preview.pageNumber,
            imageBase64: preview.imageBase64,
            htmlContent: '',
            accessibilityIssues: [],
            diagrams: [],
            status: 'cancelled',
            error: 'Cancelled before this page finished.'
          });
        }
      }

      const finalResults = Array.from(runResults.values());
      const anyOk = finalResults.some(r => r.status === 'ok');
      if (anyOk) {
        setStep('results');
      } else if (signal.aborted) {
        if (conversionMode === 'inline-diagrams') {
          setStep('select');
        } else {
          // Stay in the studio; its error panel offers Retry / Start over
          setError('Conversion cancelled before any page finished.');
        }
      } else {
        // Every page failed: show the error cards so the user can retry them
        const firstError = finalResults.find(r => r.status === 'error')?.error;
        setStep('results');
        setError(`No page could be converted. ${firstError || ''}`.trim());
      }
    } catch (err) {
      console.error(err);
      setError(formatErrorMessage(err, 'An error occurred while processing the PDF. Please try again.'));
    } finally {
      setIsProcessing(false);
      endRun(controller);
    }
  };

  const handleApplyChanges = async (userRequest: string, pageNumber: number | 'all' = 'all') => {
    if (results.length === 0) return;

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    setIsProcessing(true);
    setProcessingPhase('cleaning'); // Re-using cleaning phase for refinement
    setError(null);

    const updatedResults = [...results];
    const failures: Array<{ pageNumber: number; message: string }> = [];

    try {
      // Process each page's HTML content with the user's request
      const processPageEdit = async (index: number) => {
        const currentResult = updatedResults[index];

        // Skip if we are targeting a specific page and this isn't it
        if (pageNumber !== 'all' && currentResult.pageNumber !== pageNumber) {
          return;
        }
        // Failed/cancelled pages have no content to edit
        if (currentResult.status !== 'ok') {
          return;
        }
        if (signal.aborted) return;

        const prompt = `
          You are an expert academic editor specializing in clean semantic HTML and WCAG 2.2 AA accessibility for handwritten lecture notes.
          
          USER REQUEST: "${userRequest}"
          
          CURRENT HTML CONTENT:
          ${currentResult.htmlContent}
          
          INSTRUCTIONS:
          1. Apply the user's request precisely while preserving the overall notes structure.
          2. PRESERVE ALL NUMBERINGS & HEADINGS: Never drop question numbers, section numbers, theorem indices, or list numbers (e.g. 1., 2., 24., Q1., (a), Step 1, Case 1).
          3. UNIFORM HEADING HIERARCHY:
             - Use <h4> with numbers for all primary topics, theorems, and questions (e.g. <h4>24. What is Cauchyness good for?</h4>, <h4>Theorem 2.1: ...</h4>).
             - NEVER use <h3> inside page content.
             - NEVER separate numbers into a <p> tag before <h4> (e.g. avoid <p>24.</p><h4>Title</h4>).
             - Use <h5> for sub-headings, sub-methods, cases, or step headers (e.g. <h5>(a) Algebraic Solution</h5>, <h5>Case 1: ...</h5>).
          4. NO BOXES: Never wrap content in colored box containers (<div class="definition">, <div class="theorem">, <div class="example">, etc.). Use clean semantic HTML tags (<h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>).
          5. PRESERVE DIAGRAMS: DO NOT remove or modify any <diagram-placeholder> tags unless specifically requested.
          6. MATHJAX PRECISION: Preserve all MathJax formatting (\\( inline \\) and \\[ display \\]).
          7. UNBOXED NOTES: Ensure annotations, notes, and remarks flow naturally as standard <p> text with bold labels without <aside> or callout containers.
          8. Return ONLY the updated HTML content. Do not include markdown code blocks.
        `;

        const otherWarnings = (currentResult.warnings || []).filter(
          w => !w.startsWith('Requested change failed') && !w.startsWith('The edited output repeated')
        );
        try {
          const response = await generateContentWithRetry({
            contents: [{ parts: [{ text: prompt }] }]
          }, requestOptions);

          let responseText = response.text || '';
          const editWarnings: string[] = [];
          if (isLooping(responseText)) {
            responseText = trimRepetition(responseText);
            editWarnings.push('The edited output repeated itself and was trimmed. Please check the end of this page.');
          }

          const newHtml = normalizeHtmlStructure((responseText || currentResult.htmlContent).replace(/```html|```/g, '').trim());

          // Update the result in the array
          const warnings = [...otherWarnings, ...editWarnings];
          updatedResults[index] = {
            ...currentResult,
            htmlContent: newHtml,
            warnings: warnings.length > 0 ? warnings : undefined
          };
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // stopped: keep the old HTML silently
          console.error(`Applying changes failed for page ${currentResult.pageNumber}:`, err);
          const message = formatErrorMessage(err, 'The requested change could not be applied.');
          failures.push({ pageNumber: currentResult.pageNumber, message });
          // Keep the old HTML, flag the page
          updatedResults[index] = {
            ...currentResult,
            warnings: [...otherWarnings, `Requested change failed, the previous version was kept: ${message}`]
          };
        }
      };

      // Process pages in small paced batches
      const EDIT_CONCURRENCY = 2;
      for (let i = 0; i < updatedResults.length; i += EDIT_CONCURRENCY) {
        if (signal.aborted) break;
        const batchIndices = [];
        for (let j = i; j < Math.min(i + EDIT_CONCURRENCY, updatedResults.length); j++) {
          batchIndices.push(j);
        }
        await Promise.all(batchIndices.map(idx => processPageEdit(idx)));
        if (i + EDIT_CONCURRENCY < updatedResults.length) {
          await delay(300, signal).catch(() => { });
        }
      }
    } catch (err) {
      console.error(err);
      setError(formatErrorMessage(err, 'An error occurred while applying changes. Please try again.'));
    } finally {
      // Keep every page that finished, even when stopped or partly failed
      setResults(updatedResults);
      if (failures.length > 0) {
        const pages = failures.map(f => f.pageNumber).join(', ');
        setError(`The change could not be applied to page${failures.length === 1 ? '' : 's'} ${pages}; the previous version was kept. ${failures[0].message}`);
      }
      setIsProcessing(false);
      endRun(controller);
    }
  };

  const handleDownload = (autoOpen = false, currentResults?: PageResult[]) => {
    // Only successfully converted pages are exported; failed/cancelled pages have no content
    const dataToUse = (currentResults || results).filter(r => r.status === 'ok');
    if (dataToUse.length === 0) return;

    // Extract title from the first line of the first page.
    // Parsed with DOMParser (inert document) so model HTML never executes, then escaped on output.
    const firstPageHtml = dataToUse[0].htmlContent;
    const titleDoc = new DOMParser().parseFromString(firstPageHtml, 'text/html');
    const firstBlock = titleDoc.body.querySelector('h1, h2, h3, h4, h5, h6, p, li');
    const titleSource = (firstBlock?.textContent || titleDoc.body.textContent || '').trim();
    const firstLine = titleSource.split('\n')[0].replace(/\s+/g, ' ').trim() || 'Untitled Document';
    const docTitle = escapeHtml(firstLine.length > 100 ? firstLine.substring(0, 100) + '...' : firstLine);

    // Derive base filename without extension
    let baseFileName = customFileName.trim();
    if (baseFileName) {
      baseFileName = baseFileName.replace(/\.(html|pdf)$/i, '');
    } else {
      const cleanOriginal = originalFileName.replace(/\.pdf$/i, '').trim();
      baseFileName = `Accessible_${cleanOriginal || 'Document'}`;
    }

    const htmlFileName = `${baseFileName}.html`;
    const pdfFileName = `${baseFileName}.pdf`;

    // Process pages HTML replacing diagram placeholders with actual edited base64 images, then sanitize
    const processedPageHtmls = dataToUse.map(res => {
      let pageHtml = res.htmlContent;
      if (conversionMode === 'inline-diagrams' && res.diagrams && res.diagrams.length > 0) {
        pageHtml = replaceDiagramPlaceholders<DiagramData>(pageHtml, res.diagrams, diag => renderDiagramHtml(diag, { selfStyled: true }));
      }
      return { pageNumber: res.pageNumber, html: sanitizeHtml(pageHtml), imageBase64: escapeAttr(res.imageBase64) };
    });

    const isContinuous = noteLayoutFormat === 'continuous';

    const fullHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${docTitle} - Accessible Transcription</title>
    <script>
        window.MathJax = {
            tex: {
                inlineMath: [['\\\\(', '\\\\)']],
                displayMath: [['\\\\[', '\\\\]']]
            },
            options: {
                enableAssistiveMml: true
            }
        };
    </script>
    <script src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml-full.js" crossorigin="anonymous"></script>
    <style>
        ${getTemplateCss(stylingOptions)}
        ${isContinuous ? `
        .continuous-document {
            line-height: 1.7;
        }
        .continuous-document h2, .continuous-document h3 {
            margin-top: 1.8em;
            margin-bottom: 0.6em;
        }
        ` : ''}
    </style>
</head>
<body>
    <div class="main-wrapper">
        <main id="main-content" role="main">
            <header class="doc-header">
                <div style="flex: 1;">
                    <h1 class="doc-title">${docTitle}</h1>
                </div>
                ${originalFileBase64 ? `
                <a href="${escapeAttr(originalFileBase64)}" download="${escapeAttr(pdfFileName)}" id="download-original-pdf-link" class="download-original-btn" title="Download Original PDF">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Original PDF
                </a>
                ` : ''}
            </header>

            ${isContinuous ? `
            <article class="continuous-document">
                ${processedPageHtmls.map(item => `
                    <div id="section-anchor-${item.pageNumber}" class="section-block" style="margin-bottom: 2rem;">
                        ${conversionMode === 'side-by-side' ? `
                        <div class="side-by-side-container">
                            <div class="side-by-side-image">
                                <img src="${item.imageBase64}" alt="Original handwritten section ${item.pageNumber}">
                            </div>
                            <div class="page-content">
                                ${item.html}
                            </div>
                        </div>
                        ` : `
                        <div class="page-content">
                            ${item.html}
                        </div>
                        `}
                    </div>
                `).join('')}
            </article>
            ` : `
            ${processedPageHtmls.map((item, idx) => `
                <section id="section-anchor-${item.pageNumber}" aria-labelledby="page-title-${item.pageNumber}">
                    <h3 id="page-title-${item.pageNumber}">Page ${item.pageNumber}</h3>
                    ${conversionMode === 'side-by-side' ? `
                    <div class="side-by-side-container">
                    <div class="side-by-side-image">
                        <img src="${item.imageBase64}" alt="Original handwritten page ${item.pageNumber}">
                    </div>
                    <div class="page-content">
                        ${item.html}
                    </div>
                    </div>
                    ` : `
                    ${conversionMode === 'transcription' ? `
                    <figure>
                        <img src="${item.imageBase64}" alt="Original handwritten page ${item.pageNumber}">
                        <figcaption><strong>Original handwritten page ${item.pageNumber}</strong></figcaption>
                    </figure>
                    ` : ''}
                    <div class="page-content">
                        ${item.html}
                    </div>
                    `}
                    ${idx < processedPageHtmls.length - 1 ? '<hr style="margin: 60px 0; border: 0; border-top: 1px solid #eee;">' : ''}
                </section>
            `).join('')}
            `}
        </main>
    </div>
    <script>
        // Ensure PDF download matches the exact HTML filename even if renamed locally
        (function() {
            try {
                var path = window.location.pathname || '';
                var fileName = path.substring(path.lastIndexOf('/') + 1);
                if (fileName && fileName.indexOf('.html') !== -1) {
                    var base = fileName.replace(/\\.html$/i, '');
                    var pdfLink = document.getElementById('download-original-pdf-link');
                    if (pdfLink && base) {
                        pdfLink.setAttribute('download', base + '.pdf');
                        pdfLink.setAttribute('title', 'Download Original PDF');
                    }
                }
            } catch (e) {}
        })();
    </script>
</body>
</html>
    `.trim();

    const blob = new Blob([fullHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);

    if (autoOpen) {
      window.open(url, '_blank');
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = htmlFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#f5f5f4] font-sans selection:bg-emerald-500/30">
      {/* Header */}
      <header role="banner" className="border-b border-white/10 bg-black/50 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-[1800px] mx-auto px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="relative group">
              <div className="w-12 h-12 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-2xl shadow-emerald-500/20 rotate-3 group-hover:rotate-0 transition-transform">
                <FileText className="text-black w-7 h-7" />
              </div>
              <div className="absolute -top-1 -right-1 bg-white text-black text-[8px] font-black px-1 rounded border border-black/10 shadow-sm">
                MIT
              </div>
            </div>
            <div>
              <h1 className="font-bold text-2xl tracking-tighter italic">InkAccess 🖋️</h1>
              <div className="flex items-center gap-2">
                <p className="text-[10px] text-stone-400 font-bold uppercase tracking-[0.2em]">Accessible HTML Generator</p>
                <span className="text-[8px] text-emerald-500 font-black px-1.5 py-0.5 bg-emerald-500/10 rounded border border-emerald-500/20 ml-1">v2.5.0</span>
                <div className="flex items-center gap-1.5 ml-2 bg-white/5 px-2 py-0.5 rounded-full border border-white/10">
                  <div className={cn("w-1.5 h-1.5 rounded-full animate-pulse", isGeminiLive ? "bg-emerald-500" : "bg-red-500")} />
                  <span className="text-[8px] text-stone-300 font-black uppercase tracking-tighter">
                    {isGeminiLive ? "Live" : "Offline"}
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 ml-1 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                  <Cpu className="w-2.5 h-2.5 text-emerald-400" />
                  <span className="text-[8px] text-emerald-300 font-bold uppercase tracking-tight">
                    {selectedModel === 'gemini-3.1-flash-lite' ? '3.1 Flash Lite' : selectedModel === 'gemini-3.8-flash' ? '3.8 Flash' : '3.8 Pro'}
                  </span>
                </div>
                <span className="text-[8px] text-stone-500 font-bold uppercase tracking-widest ml-2 border-l border-white/10 pl-2">
                  MIT License • © 2026 Mahesh Sunkula
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <button
              onClick={() => setShowDocumentation(true)}
              className="flex items-center gap-2 text-stone-400 hover:text-white transition-colors text-xs font-black uppercase tracking-widest"
            >
              <HelpCircle className="w-4 h-4" />
              Documentation
            </button>

            {step === 'results' && (
              <div className="flex items-center gap-4">
                <div className="flex flex-col items-end mr-4">
                  <label htmlFor="filename" className="text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-1">File Name</label>
                  <input
                    id="filename"
                    type="text"
                    placeholder="Enter file name..."
                    value={customFileName}
                    onChange={(e) => setCustomFileName(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-emerald-500/50 transition-colors w-48"
                  />
                </div>
                <button
                  onClick={() => {
                    runControllerRef.current?.abort();
                    setStep('upload');
                    setResults([]);
                    setPreviews([]);
                    setManualSelections({});
                    detectionWarningsRef.current = {};
                    setDetectionWarnings({});
                    setIsProcessing(false);
                    setProgress({ current: 0, total: 0 });
                    setCustomFileName('');
                  }}
                  className="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white px-6 py-2.5 rounded-full font-bold text-sm transition-all border border-white/10"
                >
                  Regenerate
                </button>
                <button
                  onClick={() => handleDownload(false)}
                  aria-label="Download converted HTML document"
                  className="flex items-center gap-2 bg-white text-black px-6 py-2.5 rounded-full font-bold text-sm transition-all hover:scale-105 active:scale-95 shadow-xl shadow-white/10"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Download HTML
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main role="main" aria-busy={isProcessing} className="max-w-[1800px] mx-auto px-8 py-12 space-y-12">
        <div className="flex justify-center -mt-8 mb-4">
          <p className="text-[10px] text-stone-600 font-black uppercase tracking-[0.4em] opacity-40">Licensed under MIT • © 2026 Mahesh Sunkula</p>
        </div>
        {/* Top Section: Info & Upload */}
        <div className="w-full max-w-4xl mx-auto space-y-8">
          {step === 'upload' && (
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
                          Enhanced vision & multimodal reasoning for intricate handwriting.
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
                          Complex mathematical proofs, dense STEM notation & layout.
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
                  How it works & Best Practices
                </button>
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Upload PDF lecture notes"
                aria-describedby="upload-desc"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) processFile(file);
                }}
                className="group relative border-2 border-dashed border-white/10 hover:border-emerald-500/50 bg-white/5 rounded-[40px] p-16 flex flex-col items-center justify-center cursor-pointer transition-all hover:bg-white/[0.07]"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept=".pdf"
                  aria-hidden="true"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) processFile(file);
                  }}
                />
                <div className="w-24 h-24 bg-white/5 rounded-full flex items-center justify-center mb-8 group-hover:scale-110 transition-transform duration-500 border border-white/10">
                  <FileUp className="w-10 h-10 text-emerald-500" />
                </div>
                <h3 className="text-2xl font-bold mb-2">Drop/Upload pdf here</h3>
                <p id="upload-desc" className="text-stone-500 text-center text-sm font-medium">
                  Max 20 pages for best results.
                </p>
              </div>
              <p className="text-stone-400 text-xl leading-relaxed font-medium text-center max-w-2xl mx-auto">
                Transform your handwritten lectures into semantic, WCAG-compliant HTML with MathJax precision.
              </p>
            </>
          )}

          {step === 'select' && (
            <div className="space-y-8">
              {isProcessing && diagramDetectionMode === 'auto' && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 animate-pulse">
                    <Loader2 className="w-4 h-4 text-emerald-500 animate-spin" />
                    <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">AI is detecting diagrams...</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {renderWaitNotice()}
                    <span className="text-xs font-black text-emerald-500">{progress.current} / {progress.total}</span>
                    {renderStopButton()}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-3xl font-bold tracking-tight">
                    {conversionMode === 'inline-diagrams' ? 'Identify Diagrams' : 'Review Pages'}
                  </h2>
                  <p className="text-stone-500 mt-2">
                    {conversionMode === 'inline-diagrams'
                      ? (diagramDetectionMode === 'auto'
                        ? 'AI will automatically detect diagrams. You can review and adjust them below.'
                        : 'Use the lasso or rectangle tool to select diagrams on each page.')
                      : 'Review the extracted pages before starting the transcription.'}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  {conversionMode === 'inline-diagrams' && (
                    <button
                      onClick={() => setManualSelections({})}
                      className="p-3 bg-white/5 hover:bg-red-500/20 text-stone-400 hover:text-red-400 rounded-full transition-all border border-white/10"
                      title="Clear All Selections"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  )}
                  {conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto' && (
                    <button
                      onClick={async () => {
                        const selections = await handleAutoDetectAll();
                        // null = stopped by the user: stay here to review what was found
                        if (selections) {
                          await startConversion(selections);
                        }
                      }}
                      disabled={isProcessing}
                      className="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white px-6 py-3 rounded-full font-bold text-sm transition-all border border-white/10"
                    >
                      <Wand2 className={cn("w-4 h-4", isProcessing && "animate-spin")} />
                      Auto-Detect All
                    </button>
                  )}
                  <button
                    onClick={() => startConversion()}
                    disabled={isProcessing}
                    className="flex items-center gap-2 bg-emerald-500 text-black px-8 py-3 rounded-full font-bold text-sm transition-all hover:scale-105 active:scale-95 shadow-xl shadow-emerald-500/20 disabled:opacity-50 disabled:scale-100"
                  >
                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {isProcessing ? 'Processing...' : 'Start Conversion'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-12">
                {isProcessing && previews.length === 0 ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="bg-white/5 rounded-[32px] p-8 border border-white/10 space-y-6">
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-8 w-32" />
                        <Skeleton className="h-6 w-24" />
                      </div>
                      <Skeleton className="aspect-[3/4] w-full" />
                    </div>
                  ))
                ) : (
                  previews.map((preview) => (
                    <div key={preview.pageNumber} className="bg-white/5 rounded-[32px] p-8 border border-white/10 space-y-6">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xl font-bold">Page {preview.pageNumber}</h3>
                        <div className="flex items-center gap-4">
                          {conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto' && (
                            <button
                              onClick={async () => {
                                const controller = beginRun();
                                setIsProcessing(true);
                                try {
                                  const compressed = await compressImage(
                                    preview.imageBase64,
                                    1600,
                                    0.75
                                  );
                                  const imageBase64 = compressed.split(',')[1];
                                  const detections = await autoDetectDiagrams(imageBase64, makeRequestOptions(controller.signal));
                                  setManualSelections(prev => ({
                                    ...prev,
                                    [preview.pageNumber]: detections
                                  }));
                                  const remaining = { ...detectionWarningsRef.current };
                                  delete remaining[preview.pageNumber];
                                  detectionWarningsRef.current = remaining;
                                  setDetectionWarnings(remaining);
                                } catch (err) {
                                  if (!isAbortError(err)) {
                                    console.error(err);
                                    setError(formatErrorMessage(err, 'Failed to auto-detect diagrams on this page.'));
                                  }
                                } finally {
                                  setIsProcessing(false);
                                  endRun(controller);
                                }
                              }}
                              disabled={isProcessing}
                              className="flex items-center gap-2 px-4 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold uppercase tracking-widest rounded-lg border border-white/10 transition-all"
                            >
                              <Wand2 className={cn("w-3 h-3", isProcessing && "animate-spin")} />
                              Auto-Detect Page
                            </button>
                          )}
                          {conversionMode === 'inline-diagrams' && (
                            <div className="text-xs font-black uppercase tracking-widest text-stone-500">
                              {manualSelections[preview.pageNumber]?.length || 0} Selections
                            </div>
                          )}
                        </div>
                      </div>
                      {detectionWarnings[preview.pageNumber] && (
                        <div role="alert" className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3 text-xs">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
                          <span>
                            Automatic diagram detection failed on this page: {detectionWarnings[preview.pageNumber]} Select diagrams manually or try Auto-Detect Page again.
                          </span>
                        </div>
                      )}
                      {conversionMode === 'inline-diagrams' ? (
                        <ManualDiagramSelector
                          pageImage={preview.imageBase64}
                          selections={manualSelections[preview.pageNumber] || []}
                          onUpdate={(newSelections) => {
                            setManualSelections(prev => ({
                              ...prev,
                              [preview.pageNumber]: newSelections
                            }));
                          }}
                          onError={(err) => setError(err)}
                        />
                      ) : (
                        <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/10">
                          <img src={preview.imageBase64} alt={`Page ${preview.pageNumber}`} className="w-full h-full object-contain" />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-center pt-8">
                <button
                  onClick={() => startConversion()}
                  disabled={isProcessing}
                  className="flex items-center gap-3 bg-emerald-500 text-black px-12 py-4 rounded-full font-black text-lg transition-all hover:scale-105 active:scale-95 shadow-2xl shadow-emerald-500/40 disabled:opacity-50 disabled:scale-100"
                >
                  {isProcessing ? <Loader2 className="w-6 h-6 animate-spin" /> : <Wand2 className="w-6 h-6" />}
                  {isProcessing ? 'Processing...' : 'Finalize & Convert'}
                </button>
              </div>
            </div>
          )}

          {step === 'processing' && (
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
                                Raw HTML
                              </button>
                            </div>
                          </div>

                          <div className="flex-1 overflow-auto max-h-[620px] rounded-2xl bg-black/60 p-5 border border-white/5">
                            {pageText ? (
                              processingStreamTab === 'rendered' ? (
                                <LiveStreamingPreview
                                  html={pageText}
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
          )}

          {error && (
            <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-3xl p-8 flex items-start gap-4">
              <AlertCircle className="w-6 h-6 text-red-500 shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <h3 className="font-bold text-red-500 uppercase tracking-wider text-xs mb-2">
                  {error.includes('Quota') ? 'Daily Quota Limit Exceeded' : 'Error'}
                </h3>
                <p className="text-red-200/90 text-sm font-medium leading-relaxed">{error}</p>
                <div className="flex flex-wrap items-center gap-4 mt-5">
                  {error.includes('Quota') && selectedModel !== 'gemini-3.1-flash-lite' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedModel('gemini-3.1-flash-lite');
                        setError(null);
                      }}
                      className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-emerald-500/20 flex items-center gap-2"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Switch to Gemini 3.1 Flash Lite
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="text-xs font-black text-stone-400 hover:text-white uppercase tracking-widest hover:underline transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Section: Results */}
        <div className="w-full">
          {step === 'results' && results.length > 0 ? (
            <div className="space-y-12">
              <div className="flex items-center justify-between sticky top-24 z-40 bg-black/80 backdrop-blur-md py-6 border-b border-white/10">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center border border-emerald-500/20">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" aria-hidden="true" />
                  </div>
                  <h2 className="text-3xl font-bold tracking-tight">Output Preview</h2>
                  <span className="px-4 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-[10px] font-black uppercase tracking-widest text-emerald-400 shadow-[0_0_15px_rgba(52,211,153,0.1)]">
                    {conversionMode === 'transcription'
                      ? 'Page by Page'
                      : diagramDetectionMode === 'auto'
                        ? 'Inline Diagrams (Auto)'
                        : 'Inline Diagrams (Manual)'}
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/5 border border-white/10 rounded-full text-[10px] font-bold text-stone-300 uppercase tracking-widest">
                    <Cpu className="w-3 h-3 text-emerald-400" />
                    {selectedModel === 'gemini-3.1-flash-lite' ? '3.1 Flash Lite' : selectedModel === 'gemini-3.8-flash' ? '3.8 Flash' : '3.8 Pro'}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  {/* Continuous vs Paginated Layout Selector */}
                  <div className="flex bg-white/5 p-1 rounded-full border border-white/10" role="group" aria-label="Layout Format">
                    <button
                      onClick={() => setNoteLayoutFormat('continuous')}
                      className={cn(
                        "flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all",
                        noteLayoutFormat === 'continuous' ? "bg-emerald-400 text-black shadow-md font-black" : "text-stone-400 hover:text-stone-200"
                      )}
                      title="Continuous flow notes layout"
                    >
                      <ScrollText className="w-3.5 h-3.5" />
                      Continuous
                    </button>
                    <button
                      onClick={() => setNoteLayoutFormat('paginated')}
                      className={cn(
                        "flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all",
                        noteLayoutFormat === 'paginated' ? "bg-white text-black shadow-md font-black" : "text-stone-400 hover:text-stone-200"
                      )}
                      title="Page by page paginated layout"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Paginated
                    </button>
                  </div>

                  <div className="flex bg-white/5 p-1.5 rounded-full border border-white/10" role="group" aria-label="View mode">
                    <button
                      aria-pressed={viewMode === 'preview'}
                      onClick={() => setViewMode('preview')}
                      className={cn(
                        "flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all",
                        viewMode === 'preview' ? "bg-white text-black shadow-lg" : "text-stone-500 hover:text-stone-300"
                      )}
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      Preview
                    </button>
                    <button
                      aria-pressed={viewMode === 'code'}
                      onClick={() => setViewMode('code')}
                      className={cn(
                        "flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all",
                        viewMode === 'code' ? "bg-white text-black shadow-lg" : "text-stone-500 hover:text-stone-300"
                      )}
                    >
                      <Code className="w-4 h-4" aria-hidden="true" />
                      Note HTML
                    </button>
                    <div className="w-px h-8 bg-white/10 mx-2" />
                    <button
                      onClick={() => setShowFullPreview(true)}
                      className="flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all text-stone-500 hover:text-stone-300 hover:bg-white/5"
                    >
                      <Maximize2 className="w-4 h-4" aria-hidden="true" />
                      Preview All
                    </button>
                  </div>
                </div>
              </div>

              {/* Failed / cancelled pages summary with a one-click retry */}
              {(() => {
                const notOk = results.filter(r => r.status !== 'ok');
                if (notOk.length === 0 && !isProcessing) return null;
                return (
                  <div className={cn(
                    "flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl p-6 border",
                    notOk.length > 0 ? "bg-red-500/10 border-red-500/20" : "bg-white/5 border-white/10"
                  )}>
                    <div className="flex items-center gap-3">
                      {notOk.length > 0 ? (
                        <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Loader2 className="w-5 h-5 text-emerald-400 animate-spin shrink-0" aria-hidden="true" />
                      )}
                      <p className="text-sm font-medium text-stone-200">
                        {notOk.length > 0
                          ? `${notOk.length} page${notOk.length === 1 ? '' : 's'} not converted (${notOk.map(r => r.pageNumber).join(', ')}). They are left out of the download until converted.`
                          : 'Working…'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {renderWaitNotice()}
                      {isProcessing ? renderStopButton() : (
                        <button
                          type="button"
                          onClick={() => startConversion(undefined, undefined, { onlyPages: notOk.map(r => r.pageNumber) })}
                          className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry failed pages
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Styling Options Toggle */}
              <div className="flex justify-end">
                <button
                  onClick={() => setShowStylingPanel(!showStylingPanel)}
                  className={cn(
                    "flex items-center gap-2 px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-all border",
                    showStylingPanel
                      ? "bg-indigo-500 text-white border-indigo-400 shadow-lg shadow-indigo-500/20"
                      : "bg-white/5 text-stone-500 border-white/10 hover:bg-white/10"
                  )}
                >
                  <Edit3 className="w-3 h-3" />
                  {showStylingPanel ? 'Hide Styling' : 'Customize Styling'}
                </button>
              </div>

              {showStylingPanel && (
                <StylingPanel
                  options={stylingOptions}
                  onUpdate={(updates) => setStylingOptions(prev => ({ ...prev, ...updates }))}
                />
              )}

              {/* Math Rendering Status & Export Section */}
              <div className="flex flex-col md:flex-row gap-8 items-start justify-between bg-white/5 rounded-[32px] p-8 border border-white/10">
                <div className="space-y-4">
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-stone-500">Math Rendering Status</h3>
                  <div className="flex items-center gap-4">
                    {isTypesetting ? (
                      <div className="flex items-center gap-3 px-4 py-2 bg-amber-500/10 text-amber-500 text-xs font-black uppercase tracking-widest rounded-full border border-amber-500/20 animate-pulse">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Typesetting MathJax...
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-2 bg-emerald-500/10 text-emerald-500 text-xs font-black uppercase tracking-widest rounded-full border border-emerald-500/20">
                        <CheckCircle2 className="w-4 h-4" />
                        MathJax Rendered
                      </div>
                    )}
                    <button
                      onClick={() => handleDownload(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-xs font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open Full View
                    </button>
                  </div>
                </div>

                <div className="w-full md:w-auto space-y-3">
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-stone-500">Export Accessible Document</h3>
                  <div className="flex flex-col sm:flex-row gap-4">
                    <input
                      type="text"
                      placeholder="Enter filename..."
                      value={customFileName}
                      onChange={(e) => setCustomFileName(e.target.value)}
                      className="bg-black/40 border border-white/10 rounded-2xl px-6 py-3 text-sm focus:outline-none focus:border-emerald-500/50 transition-all min-w-[240px]"
                    />
                    <button
                      onClick={() => handleDownload(false)}
                      className="flex items-center justify-center gap-2 px-8 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-emerald-500/20"
                    >
                      <Download className="w-4 h-4" />
                      Download HTML
                    </button>
                  </div>
                  <p className="text-[10px] text-stone-400 font-medium">
                    Exports <span className="font-mono text-emerald-400">{customFileName.trim() ? (customFileName.replace(/\.(html|pdf)$/i, '') + '.html') : `Accessible_${originalFileName.replace('.pdf', '')}.html`}</span> with embedded original PDF link <span className="font-mono text-indigo-400">{customFileName.trim() ? (customFileName.replace(/\.(html|pdf)$/i, '') + '.pdf') : `Accessible_${originalFileName.replace('.pdf', '')}.pdf`}</span>
                  </p>
                </div>
              </div>

              <div className="space-y-24">
                {isProcessing && results.length === 0 ? (
                  Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="space-y-12 bg-white/5 rounded-[48px] p-16 border border-white/10">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-16">
                        <div className="lg:col-span-4 space-y-6">
                          <Skeleton className="aspect-[3/4] w-full rounded-[32px]" />
                          <Skeleton className="h-24 w-full rounded-3xl" />
                        </div>
                        <div className="lg:col-span-8 space-y-8">
                          <div className="flex justify-between">
                            <Skeleton className="h-8 w-48" />
                            <div className="flex gap-2">
                              <Skeleton className="h-10 w-32 rounded-full" />
                              <Skeleton className="h-10 w-32 rounded-full" />
                            </div>
                          </div>
                          <Skeleton className="h-[800px] w-full rounded-[40px]" />
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  results.map((res) => res.status !== 'ok' ? (
                    // Failed or cancelled page: error card with a per-page retry
                    <div
                      key={res.pageNumber}
                      role="group"
                      aria-label={`Page ${res.pageNumber} ${res.status === 'cancelled' ? 'cancelled' : 'failed'}`}
                      className={cn(
                        "rounded-[48px] p-12 border flex flex-col md:flex-row gap-8 items-start",
                        res.status === 'cancelled' ? "bg-white/5 border-white/10" : "bg-red-500/10 border-red-500/20"
                      )}
                    >
                      <img
                        src={res.imageBase64}
                        alt={`Original page ${res.pageNumber}`}
                        className="w-40 aspect-[3/4] object-cover rounded-2xl border border-white/10 opacity-80 shrink-0"
                      />
                      <div className="flex-1 space-y-4">
                        <div className="flex items-center gap-3">
                          <AlertCircle className={cn("w-5 h-5", res.status === 'cancelled' ? "text-stone-400" : "text-red-400")} aria-hidden="true" />
                          <h3 className="text-xl font-bold">
                            Page {res.pageNumber}: {res.status === 'cancelled' ? 'Cancelled' : 'Conversion failed'}
                          </h3>
                        </div>
                        <p className={cn("text-sm leading-relaxed", res.status === 'cancelled' ? "text-stone-400" : "text-red-200/90")}>
                          {res.error || (res.status === 'cancelled' ? 'This page was not converted because the run was stopped.' : 'This page could not be converted.')}
                        </p>
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => startConversion(undefined, undefined, { onlyPages: [res.pageNumber] })}
                          className="flex items-center gap-2 bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry page {res.pageNumber}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div key={res.pageNumber} className="relative space-y-12 bg-white/5 rounded-[48px] p-16 border border-white/10">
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
                              <div className="mt-8 p-6 bg-white/5 rounded-3xl border border-white/10">
                                <h4 className="text-xs font-black uppercase tracking-[0.2em] text-stone-500 mb-4">Accessibility Status</h4>
                                <div className="flex items-center gap-3">
                                  {res.accessibilityIssues.length === 0 ? (
                                    <span className="flex items-center gap-2 px-4 py-2 bg-emerald-500/10 text-emerald-500 text-xs font-black uppercase tracking-widest rounded-full border border-emerald-500/20">
                                      <CheckCircle2 className="w-4 h-4" />
                                      WCAG AA Pass
                                    </span>
                                  ) : (
                                    <span className={cn(
                                      "flex items-center gap-2 px-4 py-2 text-xs font-black uppercase tracking-widest rounded-full border",
                                      res.accessibilityIssues.some(i => i.type === 'error')
                                        ? "bg-red-500/10 text-red-500 border-red-500/20"
                                        : "bg-amber-500/10 text-amber-500 border-amber-500/20"
                                    )}>
                                      <AlertCircle className="w-4 h-4" />
                                      {res.accessibilityIssues.length} Alerts
                                    </span>
                                  )}
                                </div>
                              </div>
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
                                  setEditingHtml(res.htmlContent);
                                  setIsEditingModalOpen(true);
                                }}
                                className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-stone-400 hover:text-white text-xs font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                              >
                                <Edit3 className="w-4 h-4" />
                                Edit HTML
                              </button>
                              <button
                                onClick={() => {
                                  let pageHtml = res.htmlContent;
                                  if (conversionMode === 'inline-diagrams' && res.diagrams && res.diagrams.length > 0) {
                                    pageHtml = replaceDiagramPlaceholders<DiagramData>(pageHtml, res.diagrams, diag => renderDiagramHtml(diag, { selfStyled: true }));
                                  }
                                  navigator.clipboard.writeText(sanitizeHtml(pageHtml));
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
                  ))
                )}
              </div>

              <RequestChangesSection
                isProcessing={isProcessing}
                totalPages={results.length}
                onApplyChanges={(request, pageNumber) => handleApplyChanges(request, pageNumber)}
              />
            </div>
          ) : (
            <div className="h-[400px] flex items-center justify-center border-2 border-dashed border-white/5 rounded-[48px] text-center">
              <div className="space-y-4 opacity-20">
                <FileText className="w-20 h-20 mx-auto" />
                <p className="text-2xl font-bold uppercase tracking-widest">Awaiting Input</p>
              </div>
            </div>
          )}
        </div>
      </main>

      {showFullPreview && (
        <FullDocumentPreview
          results={results.filter(r => r.status === 'ok')}
          stylingOptions={stylingOptions}
          conversionMode={conversionMode}
          noteLayoutFormat={noteLayoutFormat}
          onClose={() => setShowFullPreview(false)}
        />
      )}

      {showDocumentation && (
        <Documentation onClose={() => setShowDocumentation(false)} />
      )}

      {/* HTML Editing Modal */}
      {isEditingModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-black/90 backdrop-blur-sm">
          <div className="bg-stone-900 w-full max-w-6xl h-full max-h-[90vh] rounded-[48px] border border-white/10 overflow-hidden flex flex-col shadow-2xl">
            <div className="p-8 border-b border-white/10 flex items-center justify-between bg-white/5">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center border border-emerald-500/20">
                  <Edit3 className="w-5 h-5 text-emerald-500" />
                </div>
                <div>
                  <h2 className="text-xl font-bold">Edit Page {editingPage} HTML</h2>
                  <p className="text-xs font-black uppercase tracking-widest text-stone-500 mt-1">Manual HTML Editor</p>
                </div>
              </div>
              <button
                onClick={() => setIsEditingModalOpen(false)}
                className="p-3 hover:bg-white/10 rounded-full transition-all text-stone-400 hover:text-white"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 p-8 overflow-hidden flex flex-col gap-6">
              <div className="flex items-center gap-2 bg-white/5 p-1 rounded-2xl self-start">
                <button
                  onClick={() => setModalViewMode('editor')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'editor' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Editor
                </button>
                <button
                  onClick={() => setModalViewMode('split')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'split' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Split
                </button>
                <button
                  onClick={() => setModalViewMode('preview')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'preview' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Preview
                </button>
              </div>

              <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-2 gap-6">
                {(modalViewMode === 'editor' || modalViewMode === 'split') && (
                  <div className={cn(
                    "bg-black/40 rounded-3xl border border-white/10 overflow-hidden flex flex-col",
                    modalViewMode === 'editor' ? "lg:col-span-2" : ""
                  )}>
                    <textarea
                      value={editingHtml}
                      onChange={(e) => setEditingHtml(e.target.value)}
                      className="w-full h-full p-8 bg-transparent text-white font-mono text-sm focus:outline-none resize-none leading-relaxed"
                      spellCheck={false}
                    />
                  </div>
                )}

                {(modalViewMode === 'preview' || modalViewMode === 'split') && (
                  <div className={cn(
                    "bg-white rounded-3xl overflow-hidden flex flex-col",
                    modalViewMode === 'preview' ? "lg:col-span-2" : ""
                  )}>
                    <div className="p-4 border-b border-stone-100 flex items-center justify-between bg-stone-50">
                      <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">Live Preview</span>
                      <button
                        onClick={renderMathInModal}
                        disabled={isTypesetting}
                        className="flex items-center gap-2 px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg transition-all disabled:opacity-50"
                      >
                        {isTypesetting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sigma className="w-3 h-3" />}
                        Render MathJax
                      </button>
                    </div>
                    <div className="flex-1 overflow-auto p-8 text-black" ref={modalPreviewRef}>
                      <style>{getTemplateCss(stylingOptions)}</style>
                      <div
                        className="prose prose-stone max-w-none"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(editingHtml) }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <button
                    onClick={async () => {
                      setIsProcessing(true);
                      try {
                        const prompt = `
                            You are an expert academic editor specializing in clean semantic HTML and WCAG 2.2 AA accessibility for handwritten lecture notes.
                            
                            TASK: Clean up and refine the HTML structure while maintaining all content, formulas, numberings, and notes structure.
                            
                            CURRENT HTML:
                            ${editingHtml}
                            
                            INSTRUCTIONS:
                            1. PRESERVE ALL NUMBERINGS & HEADINGS: Maintain all question numbers, section numbers, theorem labels, and list numbers (e.g. 1., 2., 24., Q1., (a), Step 1).
                            2. UNIFORM HEADING STRUCTURE: Use <h4> for primary topics/questions/theorems with numbers included, and <h5> for sub-headings/steps/cases. Never use <h3> inside page content.
                            3. NO BOXES: Never wrap content in colored box containers (<div class="definition">, <div class="theorem">, etc.). Use clean semantic HTML tags (<h4>, <h5>, <h6>, <p>, <ul>, <ol>, <table>).
                            4. Preserve all MathJax formatting (\\( inline \\) and \\[ display \\]) and diagram placeholders (<diagram-placeholder>).
                            5. Return ONLY the cleaned HTML without markdown code fences.
                          `;
                        const response = await generateContentWithRetry({
                          contents: [{ parts: [{ text: prompt }] }]
                        });
                        if (response.text) {
                          setEditingHtml(normalizeHtmlStructure(response.text.replace(/```html|```/g, '').trim()));
                        }
                      } catch (err) {
                        console.error(err);
                      } finally {
                        setIsProcessing(false);
                      }
                    }}
                    disabled={isProcessing}
                    className="flex items-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 text-white text-sm font-bold uppercase tracking-widest rounded-2xl border border-white/10 transition-all disabled:opacity-50"
                  >
                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    {isProcessing ? 'Refining...' : 'Refine with AI'}
                  </button>
                </div>

                <div className="flex items-center gap-4">
                  <button
                    onClick={() => setIsEditingModalOpen(false)}
                    className="px-8 py-3 text-stone-400 hover:text-white text-sm font-bold uppercase tracking-widest transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (editingPage !== null) {
                        setResults(prev => prev.map(p =>
                          p.pageNumber === editingPage ? { ...p, htmlContent: editingHtml } : p
                        ));
                      }
                      setIsEditingModalOpen(false);
                    }}
                    className="flex items-center gap-2 px-10 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-emerald-500/20"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
