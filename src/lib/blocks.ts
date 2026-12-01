/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Block-level editing of page Markdown (click-to-edit in the results preview).
 *
 * A page is a list of top-level blocks (paragraph, heading, list, equation, figure marker,
 * table, ...) as found by the Markdown builder's source map (markdown.ts `markdownBlocks`).
 * The helpers here replace, split and merge blocks by index and insert symbols at a cursor.
 * Joining puts one blank line between blocks, so a saved page is lightly reformatted but
 * renders the same.
 *
 * Pure code: safe to import from Node tests.
 */

import { markdownBlocks } from './markdown.ts';

/** The Markdown source of each top-level block, in order. */
export function splitBlocks(md: string): string[] {
  return markdownBlocks(md || '').map((b) => b.source);
}

/** Join block sources with one blank line between them; empty blocks are dropped. */
export function joinBlocks(blocks: string[]): string {
  return blocks
    .map((b) => (b || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '').replace(/^(?:[ \t]*\n)+/, ''))
    .filter((b) => b.trim() !== '')
    .join('\n\n');
}

/** Index of the first block of `blocks.slice(i)` once everything is joined and re-split. */
const indexAfter = (blocks: string[], i: number): number => splitBlocks(joinBlocks(blocks.slice(0, i))).length;

export interface BlockEditResult {
  markdown: string;
  /** Index (in the new Markdown) of the block the editor should show next. */
  index: number;
}

/** Replace block `i` with `text` (empty text removes the block). Out-of-range indexes append. */
export function replaceBlock(md: string, i: number, text: string): BlockEditResult {
  const blocks = splitBlocks(md);
  const at = Math.max(0, Math.min(i, blocks.length));
  const next = [...blocks];
  next.splice(at, at < blocks.length ? 1 : 0, text);
  const markdown = joinBlocks(next);
  const last = Math.max(0, splitBlocks(markdown).length - 1);
  return { markdown, index: Math.min(indexAfter(next, at), last) };
}

/**
 * Split block `i` at `cursor` (an offset into `text`, the edited block source) into two
 * blocks. Returns null when either side would be empty. `index` points at the second part.
 */
export function splitBlockAt(md: string, i: number, text: string, cursor: number): BlockEditResult | null {
  const pos = Math.max(0, Math.min(cursor, text.length));
  const first = text.slice(0, pos).replace(/\s+$/, '');
  const second = text.slice(pos).replace(/^\s+/, '');
  if (!first.trim() || !second.trim()) return null;
  const blocks = splitBlocks(md);
  if (i < 0 || i >= blocks.length) return null;
  const next = [...blocks.slice(0, i), first, second, ...blocks.slice(i + 1)];
  return { markdown: joinBlocks(next), index: indexAfter(next, i + 1) };
}

/**
 * Merge block `i` (with its edited source `text`) and the block after it into one block,
 * joined by a single line break (two paragraphs become one). Null when `i` is the last block.
 */
export function mergeWithNext(md: string, i: number, text: string): BlockEditResult | null {
  const blocks = splitBlocks(md);
  if (i < 0 || i + 1 >= blocks.length) return null;
  const merged = `${text.replace(/\s+$/, '')}\n${blocks[i + 1].replace(/^\s+/, '')}`;
  const next = [...blocks.slice(0, i), merged, ...blocks.slice(i + 2)];
  return { markdown: joinBlocks(next), index: indexAfter(next, i) };
}

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'equation'
  | 'figure'
  | 'description'
  | 'table'
  | 'quote'
  | 'code'
  | 'rule';

/** Words used in "Edit … block" labels. */
export const BLOCK_KIND_LABELS: Record<BlockKind, string> = {
  heading: 'heading',
  paragraph: 'paragraph',
  list: 'list',
  equation: 'equation',
  figure: 'figure',
  description: 'visual description',
  table: 'table',
  quote: 'quote',
  code: 'code',
  rule: 'divider',
};

/** What kind of block a Markdown source is (for labels and editor hints). */
export function blockKind(source: string): BlockKind {
  const s = (source || '').trim();
  const firstLine = s.split('\n')[0];
  if (/^#{1,6}(\s|$)/.test(firstLine)) return 'heading';
  if (/^\[\[\s*FIGURE\b/i.test(s)) return 'figure';
  if (/^\[\[\s*DESCRIBE\b/i.test(s)) return 'description';
  if (/^(```|~~~)/.test(firstLine)) return 'code';
  if (/^([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(s)) return 'rule';
  if ((/^\\\[[\s\S]*\\\]$/.test(s) || /^\$\$[\s\S]*\$\$$/.test(s))) return 'equation';
  if (/^([-*+]|\d{1,9}[.)])(\s|$)/.test(firstLine)) return 'list';
  if (/^>/.test(firstLine)) return 'quote';
  const second = s.split('\n')[1] || '';
  if (firstLine.includes('|') && /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(second)) return 'table';
  return 'paragraph';
}

// ---------------------------------------------------------------------------
// Cursor helpers and the symbols palette
// ---------------------------------------------------------------------------

/**
 * True when `pos` in `text` is inside math: an unclosed `\(` / `\[` / `$$` / `$` before it.
 * `\\` (a LaTeX line break) is skipped so it never counts as an escaped delimiter.
 */
export function isInsideMath(text: string, pos: number): boolean {
  const upto = (text || '').slice(0, Math.max(0, pos));
  const re = /\\\\|\\\(|\\\)|\\\[|\\\]|\$\$|\$/g;
  let open: string | null = null;
  for (const m of upto.matchAll(re)) {
    const t = m[0];
    if (t === '\\\\') continue;
    if (open === null) {
      if (t === '\\(' || t === '\\[' || t === '$$' || t === '$') open = t;
    } else if (
      (open === '\\(' && t === '\\)') ||
      (open === '\\[' && t === '\\]') ||
      (open === '$$' && t === '$$') ||
      (open === '$' && t === '$')
    ) {
      open = null;
    }
  }
  return open !== null;
}

export interface InsertResult {
  text: string;
  /** Where the caret goes after the insert. */
  cursor: number;
}

/**
 * Replace the selection [start, end) with `insert` and place the caret at `caret` within
 * the inserted text (default: after it).
 */
export function insertAtCursor(text: string, start: number, end: number, insert: string, caret?: number): InsertResult {
  const s = Math.max(0, Math.min(start, text.length));
  const e = Math.max(s, Math.min(end, text.length));
  const c = caret === undefined ? insert.length : Math.max(0, Math.min(caret, insert.length));
  return { text: text.slice(0, s) + insert + text.slice(e), cursor: s + c };
}

export interface SymbolItem {
  /** What the button shows. */
  label: string;
  /** LaTeX inserted at the cursor. */
  latex: string;
  /** Caret offset within `latex` after inserting (default: the end). */
  caret?: number;
  /** Accessible name / tooltip. */
  name: string;
}

export interface SymbolGroup {
  name: string;
  items: SymbolItem[];
}

const sym = (label: string, latex: string, name: string, caret?: number): SymbolItem =>
  caret === undefined ? { label, latex, name } : { label, latex, name, caret };

/** Palette contents: Greek letters, operators, relations, arrows and common snippets. */
export const SYMBOL_GROUPS: SymbolGroup[] = [
  {
    name: 'Greek',
    items: [
      sym('α', '\\alpha', 'alpha'), sym('β', '\\beta', 'beta'), sym('γ', '\\gamma', 'gamma'),
      sym('δ', '\\delta', 'delta'), sym('ε', '\\varepsilon', 'epsilon'), sym('θ', '\\theta', 'theta'),
      sym('λ', '\\lambda', 'lambda'), sym('μ', '\\mu', 'mu'), sym('π', '\\pi', 'pi'),
      sym('σ', '\\sigma', 'sigma'), sym('φ', '\\varphi', 'phi'), sym('ω', '\\omega', 'omega'),
      sym('Δ', '\\Delta', 'capital delta'), sym('Σ', '\\Sigma', 'capital sigma'), sym('Ω', '\\Omega', 'capital omega'),
    ],
  },
  {
    name: 'Operators',
    items: [
      sym('±', '\\pm', 'plus or minus'), sym('×', '\\times', 'times'), sym('÷', '\\div', 'divided by'),
      sym('·', '\\cdot', 'dot'), sym('∑', '\\sum_{i=1}^{n}', 'sum'), sym('∏', '\\prod', 'product'),
      sym('∫', '\\int_{a}^{b}', 'integral'), sym('∂', '\\partial', 'partial'), sym('∇', '\\nabla', 'nabla'),
      sym('∞', '\\infty', 'infinity'), sym('∘', '\\circ', 'composition'),
    ],
  },
  {
    name: 'Relations',
    items: [
      sym('≤', '\\le', 'less than or equal'), sym('≥', '\\ge', 'greater than or equal'), sym('≠', '\\ne', 'not equal'),
      sym('≈', '\\approx', 'approximately'), sym('≡', '\\equiv', 'equivalent'), sym('∈', '\\in', 'element of'),
      sym('∉', '\\notin', 'not an element of'), sym('⊂', '\\subset', 'subset'), sym('⊆', '\\subseteq', 'subset or equal'),
      sym('∪', '\\cup', 'union'), sym('∩', '\\cap', 'intersection'), sym('∀', '\\forall', 'for all'),
      sym('∃', '\\exists', 'there exists'), sym('ℝ', '\\mathbb{R}', 'real numbers'), sym('ℕ', '\\mathbb{N}', 'natural numbers'),
    ],
  },
  {
    name: 'Arrows',
    items: [
      sym('→', '\\to', 'right arrow'), sym('←', '\\leftarrow', 'left arrow'), sym('↔', '\\leftrightarrow', 'left right arrow'),
      sym('⇒', '\\Rightarrow', 'implies'), sym('⇐', '\\Leftarrow', 'is implied by'), sym('⇔', '\\iff', 'if and only if'),
      sym('↦', '\\mapsto', 'maps to'),
    ],
  },
  {
    name: 'Snippets',
    items: [
      sym('a/b', '\\frac{}{}', 'fraction', 6), sym('√', '\\sqrt{}', 'square root', 6), sym('ⁿ√', '\\sqrt[n]{}', 'nth root', 9),
      sym('x²', '^{2}', 'squared'), sym('xⁿ', '^{}', 'superscript', 2), sym('xᵢ', '_{}', 'subscript', 2),
      sym('lim', '\\lim_{x \\to }', 'limit', 12), sym('|x|', '\\left| \\right|', 'absolute value', 7),
      sym('( )', '\\left( \\right)', 'parentheses', 7), sym('vec', '\\vec{}', 'vector', 5),
      sym('matrix', '\\begin{pmatrix}  &  \\\\  &  \\end{pmatrix}', 'matrix', 16),
    ],
  },
];

/**
 * Insert a palette symbol at the selection. Inside math the LaTeX goes in as is; in plain
 * text it is wrapped in `\( \)` so it renders.
 */
export function insertSymbol(text: string, start: number, end: number, item: Pick<SymbolItem, 'latex' | 'caret'>): InsertResult {
  const caret = item.caret ?? item.latex.length;
  if (isInsideMath(text, start)) return insertAtCursor(text, start, end, item.latex, caret);
  return insertAtCursor(text, start, end, `\\(${item.latex}\\)`, caret + 2);
}
