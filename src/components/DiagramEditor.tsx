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
  Accessibility,
  AlertTriangle,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { generateContentWithRetry } from '../lib/gemini.ts';
import { safeJsonParse } from '../lib/htmlCleanup.ts';
import { buildDiagramRefinePrompt } from '../lib/prompts.ts';
import type { DiagramData } from '../lib/types.ts';

export const DiagramEditor = ({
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

      const prompt = buildDiagramRefinePrompt();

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
