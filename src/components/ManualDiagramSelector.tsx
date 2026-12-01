/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  Maximize2,
  Type,
  Trash2,
  Wand2,
  RefreshCw,
  Magnet,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { generateContentWithRetry } from '../lib/gemini.ts';
import { formatErrorMessage, safeJsonParse } from '../lib/htmlCleanup.ts';
import { buildSelectorDetectionPrompt } from '../lib/prompts.ts';
import type { ManualSelection } from '../lib/types.ts';

export const ManualDiagramSelector = ({
  pageImage,
  selections,
  onUpdate,
  onError,
  snapToInk,
  onSnapToInkChange
}: {
  pageImage: string;
  selections: ManualSelection[];
  onUpdate: (selections: ManualSelection[]) => void;
  onError?: (err: string) => void;
  /** "Snap to ink": boxes are fitted to the strokes they cover when diagrams are cropped. */
  snapToInk?: boolean;
  onSnapToInkChange?: (value: boolean) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPoints, setCurrentPoints] = useState<{ x: number; y: number }[]>([]);
  const [tool, setTool] = useState<'lasso' | 'rect'>('lasso');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragMode, setDragMode] = useState<'none' | 'move' | 'resize-tl' | 'resize-tr' | 'resize-bl' | 'resize-br'>('none');
  const [dragStart, setDragStart] = useState<{ x: number; y: number; bounds: ManualSelection['bounds']; points: ManualSelection['points'] } | null>(null);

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
        // Ink-detected boxes (not confirmed by the model or the user) are amber
        ctx.strokeStyle = isSelected ? '#34d399' : sel.autoDetected ? '#f59e0b' : '#10b981'; // emerald-400 / amber-500 / emerald-500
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
        ctx.fillStyle = isSelected ? 'rgba(52, 211, 153, 0.15)' : sel.autoDetected ? 'rgba(245, 158, 11, 0.1)' : 'rgba(16, 185, 129, 0.1)';
        ctx.fill();
        ctx.setLineDash([]);

        // Selected lasso: show the polygon inside the bounding box
        if (isSelected && sel.lasso && sel.points.length > 2) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
          ctx.lineWidth = 2;
          ctx.moveTo(sel.points[0].x * canvas.width / 1000, sel.points[0].y * canvas.height / 1000);
          sel.points.forEach(p => ctx.lineTo(p.x * canvas.width / 1000, p.y * canvas.height / 1000));
          ctx.closePath();
          ctx.stroke();
        }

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

      const prompt = buildSelectorDetectionPrompt();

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
        const start = { x, y, bounds: { ...sel.bounds }, points: sel.points };

        if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymin) < handleSize) {
          setDragMode('resize-tl');
          setDragStart(start);
          return;
        }
        if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymin) < handleSize) {
          setDragMode('resize-tr');
          setDragStart(start);
          return;
        }
        if (Math.abs(x - xmin) < handleSize && Math.abs(y - ymax) < handleSize) {
          setDragMode('resize-bl');
          setDragStart(start);
          return;
        }
        if (Math.abs(x - xmax) < handleSize && Math.abs(y - ymax) < handleSize) {
          setDragMode('resize-br');
          setDragStart(start);
          return;
        }

        // Check for move hit
        if (x >= xmin && x <= xmax && y >= ymin && y <= ymax) {
          setDragMode('move');
          setDragStart(start);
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
      setDragStart({ x, y, bounds: { ...hit.bounds }, points: hit.points });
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

      const rectPoints = [
        { x: newBounds.xmin, y: newBounds.ymin },
        { x: newBounds.xmax, y: newBounds.ymin },
        { x: newBounds.xmax, y: newBounds.ymax },
        { x: newBounds.xmin, y: newBounds.ymax }
      ];
      const updatedSelections = selections.map(s => {
        if (s.id !== selectedId) return s;
        // Moving a lasso keeps its shape; resizing turns it into a rectangle
        if (dragMode === 'move' && s.lasso) {
          return { ...s, bounds: newBounds, points: dragStart.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
        }
        // An edited box has been checked by the user
        return { ...s, bounds: newBounds, points: rectPoints, lasso: false, autoDetected: false };
      });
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
    // A lasso needs at least a triangle to clip to; shorter strokes behave like a rectangle
    const isLasso = tool === 'lasso' && currentPoints.length >= 3;
    const newSelection: ManualSelection = {
      id: newId,
      points: isLasso ? currentPoints : [
        { x: xmin, y: ymin },
        { x: xmax, y: ymin },
        { x: xmax, y: ymax },
        { x: xmin, y: ymax }
      ],
      bounds: { xmin, ymin, xmax, ymax },
      ...(isLasso ? { lasso: true } : {})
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
            aria-label="Lasso tool (crop follows the drawn outline)"
            aria-pressed={tool === 'lasso'}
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
            aria-label="Rectangle tool"
            aria-pressed={tool === 'rect'}
          >
            <Maximize2 className="w-5 h-5" />
          </button>
          <div className="w-px h-6 bg-white/10 mx-2" />
          <button
            onClick={() => onUpdate([])}
            className="p-2 rounded-lg hover:bg-red-500/20 text-red-400 transition-all"
            title="Clear All"
            aria-label="Clear all selections"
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

          {onSnapToInkChange && (
            <>
              <div className="w-px h-6 bg-white/10 mx-2" />
              <label
                className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-stone-400 cursor-pointer select-none"
                title="Fit each box to the pen strokes it covers when the diagram is cropped"
              >
                <input
                  type="checkbox"
                  checked={snapToInk !== false}
                  onChange={(e) => onSnapToInkChange(e.target.checked)}
                  className="accent-emerald-500"
                />
                <Magnet className="w-3 h-3" aria-hidden="true" />
                Snap to ink
              </label>
            </>
          )}
        </div>
        <div className="text-[10px] font-bold uppercase tracking-widest text-stone-500 flex items-center gap-4">
          <span className="text-emerald-500/60">Click to select • Drag to move/resize</span>
          {selections.some(s => s.autoDetected) && (
            <span className="text-amber-400/80">Amber = found from ink, please check</span>
          )}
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
