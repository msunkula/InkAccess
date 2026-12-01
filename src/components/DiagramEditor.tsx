/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Eraser,
  Maximize2,
  Minimize2,
  Type,
  Trash2,
  Undo2,
  Redo2,
  RotateCcw,
  Wand2,
  RefreshCw,
  AlertTriangle,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { isAbortError } from '../lib/gemini.ts';
import { formatErrorMessage } from '../lib/htmlCleanup.ts';
import { describeFigure } from '../lib/describe.ts';
import { parseDiagramIndex, MIN_DIAGRAM_WIDTH, MAX_DIAGRAM_WIDTH } from '../lib/diagrams.ts';
import { altTextIssue, ALT_TARGET_LENGTH } from '../lib/altText.ts';
import type { DiagramData, FigureAlign } from '../lib/types.ts';

const ALIGN_OPTIONS: Array<{ value: FigureAlign; label: string; Icon: typeof AlignLeft }> = [
  { value: 'left', label: 'Left', Icon: AlignLeft },
  { value: 'center', label: 'Center', Icon: AlignCenter },
  { value: 'right', label: 'Right', Icon: AlignRight },
];

export const DiagramEditor = ({
  diagram,
  onUpdate,
  pageMarkdown,
  pageNumber
}: {
  diagram: DiagramData;
  onUpdate: (updates: Partial<DiagramData>) => void;
  /** Markdown of the page, sent as context when describing the figure with AI. */
  pageMarkdown?: string;
  /** Page number, used for the element id the review queue scrolls to. */
  pageNumber?: number;
  key?: string;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isErasing, setIsErasing] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [brushSize, setBrushSize] = useState(20);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isRefining, setIsRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const refineControllerRef = useRef<AbortController | null>(null);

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

  // Cancel an in-flight AI description when the editor goes away
  useEffect(() => () => refineControllerRef.current?.abort(), []);

  const addToHistory = (newBase64: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newBase64);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
    onUpdate({ editedBase64: newBase64 });
  };

  // Context-aware description: the crop plus the page text around this figure's marker
  const refineWithAI = async () => {
    if (isRefining) return;
    setIsRefining(true);
    setRefineError(null);
    const controller = new AbortController();
    refineControllerRef.current = controller;

    try {
      const index = parseDiagramIndex(diagram.id);
      const described = await describeFigure({
        cropBase64: diagram.editedBase64,
        pageMarkdown: pageMarkdown || '',
        figureIndex: index >= 0 ? index : 0,
        userAlt: diagram.alt,
        signal: controller.signal
      });
      const updates: Partial<DiagramData> = {};
      if (described.alt) updates.alt = described.alt;
      if (described.title) updates.title = described.title.slice(0, 200);
      if (described.description) updates.description = described.description;
      if (Object.keys(updates).length > 0) {
        onUpdate(updates);
      }
    } catch (err) {
      if (!isAbortError(err)) {
        console.error('AI Refinement error:', err);
        setRefineError(formatErrorMessage(err, 'Could not describe this figure.'));
      }
    } finally {
      if (refineControllerRef.current === controller) refineControllerRef.current = null;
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

  const align: FigureAlign = diagram.align || 'center';
  const altIssue = altTextIssue(diagram.alt || '');
  const altLength = (diagram.alt || '').trim().length;
  const fieldId = `diagram-${pageNumber ?? 'x'}-${diagram.id}`;
  const inputClass = "w-full bg-white border border-stone-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500/50 transition-all shadow-inner";
  const labelClass = "text-[10px] font-black uppercase tracking-widest text-stone-500";

  return (
    <div
      id={pageNumber !== undefined ? `diagram-${pageNumber}-${diagram.id}` : undefined}
      tabIndex={-1}
      className="group relative bg-stone-50 rounded-2xl p-6 border border-stone-200 my-8 transition-all hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-400"
    >
      {(diagram.needsReview || diagram.title) && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          {diagram.title && (
            <span className="text-sm font-bold text-stone-700">{diagram.title}</span>
          )}
          {diagram.needsReview && (
            <span
              role="status"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-black uppercase tracking-widest"
              title={diagram.autoDetected
                ? 'This figure was found automatically from the ink. Check that it is a real diagram, its position and description.'
                : 'This diagram was placed or described automatically. Check its position and description.'}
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
        <div className="flex flex-wrap items-center gap-4">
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
            <Minimize2 className="w-4 h-4 text-stone-400" aria-hidden="true" />
            <input
              type="range"
              min={MIN_DIAGRAM_WIDTH}
              max={MAX_DIAGRAM_WIDTH}
              step="5"
              value={Math.min(MAX_DIAGRAM_WIDTH, Math.max(MIN_DIAGRAM_WIDTH, diagram.width))}
              onChange={(e) => onUpdate({ width: parseInt(e.target.value) })}
              aria-label="Figure width (percent of the text column)"
              className="w-32 accent-emerald-500"
            />
            <Maximize2 className="w-4 h-4 text-stone-400" aria-hidden="true" />
            <span className="text-[10px] font-bold text-stone-400 ml-2">{Math.min(MAX_DIAGRAM_WIDTH, diagram.width)}%</span>
          </div>

          <div className="h-4 w-px bg-stone-300 mx-2" />

          <div className="flex items-center gap-1" role="group" aria-label="Figure alignment">
            {ALIGN_OPTIONS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => onUpdate(value === 'center' ? { align: value, wrap: false } : { align: value })}
                aria-pressed={align === value}
                title={`Align ${label.toLowerCase()}`}
                className={cn(
                  "p-1.5 rounded-lg transition-colors",
                  align === value ? "bg-emerald-500 text-white" : "bg-stone-200 text-stone-600 hover:bg-stone-300"
                )}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span className="sr-only">{label}</span>
              </button>
            ))}
            <label
              className={cn(
                "flex items-center gap-1.5 ml-2 text-[10px] font-bold uppercase tracking-widest",
                align === 'center' ? "text-stone-300 cursor-not-allowed" : "text-stone-500 cursor-pointer"
              )}
              title="Let text flow beside the figure (left or right alignment only)"
            >
              <input
                type="checkbox"
                checked={!!diagram.wrap && align !== 'center'}
                disabled={align === 'center'}
                onChange={(e) => onUpdate({ wrap: e.target.checked })}
                className="accent-emerald-500"
              />
              Wrap text
            </label>
          </div>

          <div className="h-4 w-px bg-stone-300 mx-2" />

          <button
            onClick={refineWithAI}
            disabled={isRefining}
            title="Write a title, description and short alt text using the figure and the page text around it"
            className={cn(
              "p-2 rounded-lg transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-widest",
              isRefining ? "bg-indigo-500/20 text-indigo-400" : "bg-indigo-500 text-white hover:bg-indigo-600 shadow-lg shadow-indigo-500/20"
            )}
          >
            {isRefining ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {isRefining ? "Describing..." : "Refine with AI"}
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

      {refineError && (
        <p role="alert" className="mb-4 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {refineError}
        </p>
      )}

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
            width: `${Math.min(MAX_DIAGRAM_WIDTH, diagram.width)}%`,
            height: 'auto',
            display: 'block',
            margin: align === 'left' ? '0 auto 0 0' : align === 'right' ? '0 0 0 auto' : '0 auto'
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
        <div className="flex items-center gap-2 text-stone-500">
          <Type className="w-4 h-4" aria-hidden="true" />
          <span className="text-xs font-black uppercase tracking-widest">Accessibility</span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor={`${fieldId}-alt`} className={labelClass}>Alt text (short, plain words)</label>
            <span className={cn("text-[10px] font-bold", altLength > ALT_TARGET_LENGTH ? "text-amber-600" : "text-stone-400")}>
              {altLength}/{ALT_TARGET_LENGTH}
            </span>
          </div>
          <textarea
            id={`${fieldId}-alt`}
            value={diagram.alt}
            onChange={(e) => onUpdate({ alt: e.target.value })}
            placeholder="One sentence saying what the figure shows, e.g. Graph of a parabola opening upward."
            aria-describedby={altIssue ? `${fieldId}-alt-issue` : undefined}
            rows={2}
            className={cn(inputClass, "resize-y min-h-[60px]")}
          />
          {altIssue && (
            <p id={`${fieldId}-alt-issue`} className="flex items-start gap-1.5 text-[11px] text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              {altIssue}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor={`${fieldId}-title`} className={labelClass}>Title (shown under the figure)</label>
            <input
              id={`${fieldId}-title`}
              type="text"
              value={diagram.title || ''}
              onChange={(e) => onUpdate({ title: e.target.value })}
              placeholder="e.g. Graph of \(y = x^2\)"
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${fieldId}-caption`} className={labelClass}>Caption (optional)</label>
            <input
              id={`${fieldId}-caption`}
              type="text"
              value={diagram.caption || ''}
              onChange={(e) => onUpdate({ caption: e.target.value })}
              placeholder="e.g. Figure 1"
              className={inputClass}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={`${fieldId}-desc`} className={labelClass}>Detailed description</label>
          <textarea
            id={`${fieldId}-desc`}
            value={diagram.description || ''}
            onChange={(e) => onUpdate({ description: e.target.value })}
            placeholder="2-5 sentences: axes, labels, values, trends and what the figure shows. Math like \(x^2\) is allowed."
            className={cn(inputClass, "min-h-[100px] resize-y")}
          />
        </div>

        <p className="text-[10px] text-stone-400 leading-relaxed">
          The alt text is read by screen readers in place of the image, so keep it short and free of LaTeX. The title and caption appear under the figure, and the detailed description sits in an expandable "Detailed description" section.
        </p>
      </div>
    </div>
  );
};
