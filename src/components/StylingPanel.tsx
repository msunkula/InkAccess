/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  Edit3,
} from 'lucide-react';
import type { StylingOptions } from '../lib/types.ts';

export const StylingPanel = ({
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
