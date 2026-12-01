/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Check, X, Scissors, Link as LinkIcon, Sigma } from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { SYMBOL_GROUPS, insertSymbol, BLOCK_KIND_LABELS, type BlockKind, type SymbolItem } from '../lib/blocks.ts';

export interface BlockEditorProps {
  key?: string | number; // allowed for list rendering (no @types/react JSX key typing in this project)
  /** Markdown source of the block being edited. */
  initialSource: string;
  kind: BlockKind;
  /** 0-based block index, used for ids and labels. */
  index: number;
  pageNumber: number;
  onSave: (text: string) => void;
  onCancel: () => void;
  /** Split at `cursor`; return false when the split is not possible (one side empty). */
  onSplit: (text: string, cursor: number) => boolean;
  /** Merge with the next block; return false when not possible. */
  onMerge: (text: string) => boolean;
  canMerge: boolean;
}

const HINTS: Partial<Record<BlockKind, string>> = {
  figure: 'Keep the figure marker on its own line: [[FIGURE n: short description]].',
  equation: 'Display math goes between \\[ and \\] (or $$ and $$).',
  heading: 'Start with ## for a main heading, ### or #### for smaller ones.',
  list: 'Start items with - or 1. and indent nested items by two spaces.',
  table: 'Pipe table: a header row, a separator row like | --- | --- |, then the rows.',
};

/**
 * Inline Markdown editor for one block of a result page. Esc cancels, Ctrl+Enter
 * (Cmd+Enter on macOS) saves. The symbols palette inserts LaTeX at the cursor.
 */
export const BlockEditor = ({
  initialSource,
  kind,
  index,
  pageNumber,
  onSave,
  onCancel,
  onSplit,
  onMerge,
  canMerge,
}: BlockEditorProps) => {
  const [text, setText] = useState(initialSource);
  const [showPalette, setShowPalette] = useState(false);
  const [groupIndex, setGroupIndex] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const baseId = `block-editor-${pageNumber}-${index}`;

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }, []);

  const lineCount = text.split('\n').length;
  const rows = Math.min(16, Math.max(3, lineCount + 1));

  const save = () => onSave(text);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      save();
    }
  };

  const insert = (item: SymbolItem) => {
    const ta = textareaRef.current;
    const start = ta ? ta.selectionStart : text.length;
    const end = ta ? ta.selectionEnd : text.length;
    const result = insertSymbol(text, start, end, item);
    setText(result.text);
    setNotice(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(result.cursor, result.cursor);
    });
  };

  const split = () => {
    const ta = textareaRef.current;
    const cursor = ta ? ta.selectionStart : text.length;
    if (!onSplit(text, cursor)) {
      setNotice('Place the cursor between two parts of the block to split it.');
      textareaRef.current?.focus();
    }
  };

  const merge = () => {
    if (!onMerge(text)) {
      setNotice('There is no block after this one to merge with.');
      textareaRef.current?.focus();
    }
  };

  const group = SYMBOL_GROUPS[groupIndex] || SYMBOL_GROUPS[0];
  const hint = HINTS[kind];
  const buttonClass = "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border transition-all disabled:opacity-40";

  return (
    <div
      // tex2jax_ignore / mathjax_ignore: keep the page-wide MathJax pass out of the editor UI
      className="not-prose tex2jax_ignore mathjax_ignore my-4 rounded-2xl bg-stone-900 text-white border border-white/10 shadow-xl p-4 space-y-3"
      role="group"
      aria-label={`Editing ${BLOCK_KIND_LABELS[kind]} block`}
      onKeyDown={handleKeyDown}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${baseId}-text`} className="text-[10px] font-black uppercase tracking-widest text-stone-400">
          Edit {BLOCK_KIND_LABELS[kind]} (Markdown)
        </label>
        <span id={`${baseId}-keys`} className="text-[10px] text-stone-500">
          Ctrl+Enter to save, Esc to cancel
        </span>
      </div>

      <textarea
        ref={textareaRef}
        id={`${baseId}-text`}
        value={text}
        onChange={(e) => { setText(e.target.value); setNotice(null); }}
        rows={rows}
        spellCheck={false}
        aria-describedby={`${baseId}-keys${hint ? ` ${baseId}-hint` : ''}`}
        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 font-mono text-sm leading-relaxed text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 resize-y"
      />

      {hint && (
        <p id={`${baseId}-hint`} className="text-[11px] text-stone-400">{hint}</p>
      )}

      {notice && (
        <p role="status" className="text-[11px] text-amber-300">{notice}</p>
      )}

      {showPalette && (
        <div className="space-y-2 bg-black/30 border border-white/10 rounded-xl p-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Symbol groups">
            {SYMBOL_GROUPS.map((g, gi) => (
              <button
                key={g.name}
                type="button"
                onClick={() => setGroupIndex(gi)}
                aria-pressed={gi === groupIndex}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest border transition-colors",
                  gi === groupIndex
                    ? "bg-emerald-500 text-white border-emerald-400"
                    : "bg-white/5 text-stone-400 border-white/10 hover:text-white"
                )}
              >
                {g.name}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label={`${group.name} symbols`}>
            {group.items.map((item) => (
              <button
                key={item.name}
                type="button"
                // Keep the textarea selection when clicking with the mouse
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(item)}
                aria-label={`Insert ${item.name}`}
                title={`${item.name}: ${item.latex}`}
                className="min-w-[2.25rem] px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-sm text-white transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPalette((v) => !v)}
            aria-expanded={showPalette}
            className={cn(buttonClass, showPalette ? "bg-indigo-500 text-white border-indigo-400" : "bg-white/5 text-stone-300 border-white/10 hover:bg-white/10")}
          >
            <Sigma className="w-3.5 h-3.5" aria-hidden="true" />
            Symbols
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={split}
            title="Split this block in two at the cursor"
            className={cn(buttonClass, "bg-white/5 text-stone-300 border-white/10 hover:bg-white/10")}
          >
            <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
            Split
          </button>
          <button
            type="button"
            onClick={merge}
            disabled={!canMerge}
            title="Merge this block with the next one"
            className={cn(buttonClass, "bg-white/5 text-stone-300 border-white/10 hover:bg-white/10")}
          >
            <LinkIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Merge with next
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={cn(buttonClass, "bg-white/5 text-stone-300 border-white/10 hover:bg-white/10")}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            className={cn(buttonClass, "bg-emerald-500 text-white border-emerald-400 hover:bg-emerald-600")}
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
