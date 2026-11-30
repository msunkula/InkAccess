/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useState, useEffect } from 'react';
import {
  Wand2,
  RefreshCw,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';

export const RequestChangesSection = ({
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
