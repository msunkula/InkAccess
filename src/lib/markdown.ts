/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Deterministic, zero-dependency Markdown -> HTML builder for converted pages.
 *
 * The model emits Markdown + LaTeX + a few `[[...]]` markers; this module is the
 * only place that turns that into tags. Every piece of text is HTML-escaped, so
 * model output can never inject markup.
 *
 * Supported subset:
 * - `#`/`##` -> <h4>, `###` -> <h5>, `####`..`######` -> <h6> (matches the page template,
 *   where <h2>/<h3> are reserved for the document and page dividers)
 * - paragraphs (two trailing spaces = <br>), `-`/`*`/`+` and `1.` lists (nested),
 *   `>` blockquotes, GFM pipe tables, fenced code, `---` rules
 * - **bold**, __bold__, *italic*, _italic_, `code`, backslash escapes
 * - math: \( \), \[ \], $ $ and $$ $$ (dollars are normalized to the backslash forms);
 *   math is protected before any other inline processing and emitted verbatim (escaped)
 * - markers: [[FIGURE n: description]], [[DESCRIBE: description]],
 *   [[illegible]] and [[illegible: best guess]]
 */

import { escapeAttr, escapeHtml } from './html.ts';
import { reconcilePlaceholders } from './diagrams.ts';

/** How `[[FIGURE n: ...]]` markers are rendered. */
export type FigureMode = 'placeholder' | 'describe';

export interface MarkdownOptions {
  /**
   * 'placeholder' (default): `<diagram-placeholder id="diag-n" data-desc="...">` that the
   * UI/export later replaces with the cropped image. 'describe': a visible description
   * block (used by modes that do not crop diagrams).
   */
  figures?: FigureMode;
}

export interface FigureMarker {
  /** 0-based selection index (matches `diag-N`). */
  index: number;
  description: string;
}

// ---------------------------------------------------------------------------
// Tokens: spans that must survive block/inline parsing untouched are replaced
// by private-use placeholders \uE000<i>\uE001 and restored at render time.
// ---------------------------------------------------------------------------

const T_OPEN = '\uE000';
const T_CLOSE = '\uE001';
const TOKEN_RE = /\uE000(\d+)\uE001/g;
const TOKEN_ONLY_RE = /^\s*\uE000(\d+)\uE001\s*$/;

type Token =
  | { kind: 'fence'; raw: string; lang: string; code: string }
  | { kind: 'code'; raw: string; code: string }
  | { kind: 'figure'; raw: string; index: number; description: string }
  | { kind: 'describe'; raw: string; description: string }
  | { kind: 'illegible'; raw: string; guess: string }
  | { kind: 'math'; raw: string; display: boolean; inner: string }
  | { kind: 'escape'; raw: string; char: string };

const isBlockToken = (t: Token | undefined): boolean =>
  !!t && (t.kind === 'fence' || t.kind === 'figure' || t.kind === 'describe');

/**
 * Marker body: anything up to the first `]]` that is not followed by another `]`
 * (so "[0,1]]]" keeps its bracket), single line breaks allowed, blank lines not.
 */
const MARKER_RE = /\[\[\s*(FIGURE|DESCRIBE|illegible)\b((?:[^\n]|\n(?![ \t]*\n))*?)\]\](?!\])/gi;
/** A FIGURE marker body after the keyword: " 3: description" / " 3 - description" / " 3". */
const FIGURE_BODY_RE = /^\s*(\d+)\s*(?:[:\-\u2013\u2014]\s*([\s\S]*?))?\s*$/;
/** A DESCRIBE / illegible body after the keyword: ": text" or empty. */
const TEXT_BODY_RE = /^\s*(?::\s*([\s\S]*?))?\s*$/;

const FENCE_RE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^\n`]*)\n([\s\S]*?)\n[ \t]{0,3}\1[ \t]*$/gm;
/** An unterminated fence (e.g. while streaming) runs to the end of the text. */
const OPEN_FENCE_RE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^\n`]*)\n([\s\S]*)$/m;
const CODE_SPAN_RE = /(`+)(?!`)((?:[^\n]|\n(?![ \t]*\n))*?[^`])\1(?!`)/g;
const DISPLAY_DOLLAR_RE = /\$\$((?:[^$]|\$(?!\$))+?)\$\$/g;
const DISPLAY_BRACKET_RE = /\\\[([\s\S]+?)\\\]/g;
const INLINE_PAREN_RE = /\\\(([\s\S]+?)\\\)/g;
/** `$x$`: no space just inside the dollars and no digit right after, so "$5 and $10" stays text. */
const INLINE_DOLLAR_RE = /(?<![\\$\w])\$(?=\S)([^$\n]+?)(?<=[^\s\\])\$(?![\d$])/g;
const ESCAPE_RE = /\\([\\`*_{}[\]()#+\-.!|>~<$])/g;

interface TokenState {
  tokens: Token[];
}

const stash = (state: TokenState, token: Token): string => {
  state.tokens.push(token);
  return `${T_OPEN}${state.tokens.length - 1}${T_CLOSE}`;
};

/** Expand any tokens inside `s` back to the source text they replaced. */
const rawOf = (s: string, state: TokenState): string =>
  s.replace(TOKEN_RE, (_m, i: string) => {
    const t = state.tokens[Number(i)];
    return t ? rawOf(t.raw, state) : '';
  });

const cleanMarkerText = (s: string | undefined): string => (s || '').replace(/\s+/g, ' ').trim();

/** Block tokens are padded with blank lines so they always form their own block. */
const asBlock = (tok: string): string => `\n\n${tok}\n\n`;

/** Replace every protected span with a token, in an order that keeps them independent. */
function tokenize(md: string, state: TokenState): string {
  let text = md
    .replace(/\r\n?/g, '\n')
    // Private-use characters are reserved for tokens; never trust them in input.
    .replace(/[\uE000\uE001]/g, '');

  // 1. Fenced code blocks (content is literal)
  text = text.replace(FENCE_RE, (raw, _fence: string, lang: string, code: string) =>
    asBlock(stash(state, { kind: 'fence', raw, lang: lang.trim(), code })));
  text = text.replace(OPEN_FENCE_RE, (raw, _fence: string, lang: string, code: string) =>
    asBlock(stash(state, { kind: 'fence', raw, lang: lang.trim(), code })));

  // 2. Code spans (content is literal)
  text = text.replace(CODE_SPAN_RE, (raw, _ticks: string, code: string) => {
    const trimmed = /^ .*[^ ].* $/s.test(code) ? code.slice(1, -1) : code;
    return stash(state, { kind: 'code', raw, code: trimmed.replace(/\n/g, ' ') });
  });

  // 3. [[...]] markers
  text = text.replace(MARKER_RE, (raw, keyword: string, body: string) => {
    const kw = keyword.toLowerCase();
    if (kw === 'figure') {
      const m = FIGURE_BODY_RE.exec(body);
      if (!m) return raw;
      return asBlock(stash(state, {
        kind: 'figure',
        raw,
        index: Number(m[1]),
        description: cleanMarkerText(rawOf(m[2] || '', state)),
      }));
    }
    const m = TEXT_BODY_RE.exec(body);
    if (!m) return raw;
    const value = cleanMarkerText(rawOf(m[1] || '', state));
    if (kw === 'describe') {
      return asBlock(stash(state, { kind: 'describe', raw, description: value }));
    }
    return stash(state, { kind: 'illegible', raw, guess: value });
  });

  // 4. Math (protected before escapes/emphasis so `_`, `*`, `\` inside LaTeX are untouched)
  text = text.replace(DISPLAY_DOLLAR_RE, (raw, inner: string) =>
    stash(state, { kind: 'math', raw, display: true, inner }));
  text = text.replace(DISPLAY_BRACKET_RE, (raw, inner: string) =>
    stash(state, { kind: 'math', raw, display: true, inner }));
  text = text.replace(INLINE_PAREN_RE, (raw, inner: string) =>
    stash(state, { kind: 'math', raw, display: false, inner }));
  text = text.replace(INLINE_DOLLAR_RE, (raw, inner: string) =>
    stash(state, { kind: 'math', raw, display: false, inner }));

  // 5. Backslash escapes of Markdown punctuation
  text = text.replace(ESCAPE_RE, (raw, char: string) => stash(state, { kind: 'escape', raw, char }));

  return text;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

interface RenderContext extends TokenState {
  figures: FigureMode;
}

const visualDescHtml = (description: string): string =>
  `<div class="visual-desc"><strong>Visual Description:</strong> ${escapeHtml(description)}</div>`;

function renderToken(t: Token, ctx: RenderContext): string {
  switch (t.kind) {
    case 'fence':
      return `<pre><code${t.lang ? ` class="language-${escapeAttr(t.lang.split(/\s+/)[0])}"` : ''}>${escapeHtml(t.code)}</code></pre>`;
    case 'code':
      return `<code>${escapeHtml(rawOf(t.code, ctx))}</code>`;
    case 'figure':
      if (ctx.figures === 'describe') {
        return t.description ? visualDescHtml(t.description) : '';
      }
      return `<diagram-placeholder id="diag-${t.index}" data-desc="${escapeAttr(t.description)}"></diagram-placeholder>`;
    case 'describe':
      return t.description ? visualDescHtml(t.description) : '';
    case 'illegible':
      return t.guess
        ? `<span class="illegible" title="${escapeAttr(t.guess)}">[illegible]</span>`
        : '<span class="illegible">[illegible]</span>';
    case 'math': {
      const inner = rawOf(t.inner, ctx);
      return escapeHtml(t.display ? `\\[${inner}\\]` : `\\(${inner}\\)`);
    }
    case 'escape':
      return escapeHtml(t.char);
  }
}

const restoreTokens = (html: string, ctx: RenderContext): string =>
  html.replace(TOKEN_RE, (_m, i: string) => {
    const t = ctx.tokens[Number(i)];
    return t ? renderToken(t, ctx) : '';
  });

/** Inline formatting: escape, emphasis, then restore protected spans. */
function renderInline(text: string, ctx: RenderContext): string {
  let h = escapeHtml(text);
  h = h.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(?<![\w_])__(?=\S)([\s\S]*?\S)__(?![\w_])/g, '<strong>$1</strong>');
  h = h.replace(/(?<![*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '<em>$1</em>');
  h = h.replace(/(?<![\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/g, '<em>$1</em>');
  // Hard line break: two or more trailing spaces before a newline
  h = h.replace(/[ \t]{2,}\n/g, '<br>\n');
  return restoreTokens(h, ctx);
}

interface Block {
  type: 'p' | 'other';
  html: string;
}

const HEADING_RE = /^[ \t]{0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR_RE = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^[ \t]{0,3}>/;
const LIST_ITEM_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const TABLE_SEP_RE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

const indentWidth = (ws: string): number => ws.replace(/\t/g, '    ').length;

interface ListItemMatch {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
  /** Column where the item's content starts. */
  contentIndent: number;
}

function matchListItem(line: string): ListItemMatch | null {
  const m = LIST_ITEM_RE.exec(line);
  if (!m) return null;
  const indent = indentWidth(m[1]);
  const marker = m[2];
  const spaces = m[3] ? indentWidth(m[3]) : 1;
  const ordered = /\d/.test(marker);
  return {
    indent,
    ordered,
    start: ordered ? parseInt(marker, 10) : 1,
    content: m[4] || '',
    contentIndent: indent + marker.length + (spaces > 4 ? 1 : spaces),
  };
}

const isTableStart = (lines: string[], i: number): boolean =>
  i + 1 < lines.length &&
  lines[i].includes('|') &&
  TABLE_SEP_RE.test(lines[i + 1]) &&
  (lines[i + 1].includes('|') || lines[i].trim().startsWith('|'));

const splitRow = (line: string): string[] => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
};

const isBlockTokenLine = (line: string, ctx: RenderContext): boolean => {
  const m = TOKEN_ONLY_RE.exec(line);
  return !!m && isBlockToken(ctx.tokens[Number(m[1])]);
};

/** Lines that end a paragraph without a blank line in between. */
const startsBlock = (lines: string[], i: number, ctx: RenderContext): boolean => {
  const line = lines[i];
  return (
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    QUOTE_RE.test(line) ||
    !!matchListItem(line) ||
    isTableStart(lines, i) ||
    isBlockTokenLine(line, ctx)
  );
};

/** Strip up to `n` columns of leading whitespace. */
const dedent = (line: string, n: number): string => {
  let col = 0;
  let idx = 0;
  while (idx < line.length && col < n) {
    const ch = line[idx];
    if (ch === ' ') col += 1;
    else if (ch === '\t') col += 4;
    else break;
    idx += 1;
  }
  return line.slice(idx);
};

function parseList(lines: string[], start: number, ctx: RenderContext): { html: string; next: number } {
  const first = matchListItem(lines[start])!;
  const base = first.indent;
  const items: string[][] = [];
  let current: string[] = [];
  let currentIndent = first.contentIndent;
  let i = start;

  const isSibling = (m: ListItemMatch | null): m is ListItemMatch =>
    !!m && m.ordered === first.ordered && m.indent <= base + 1;

  while (i < lines.length) {
    const line = lines[i];
    const m = matchListItem(line);

    if (i === start || isSibling(m)) {
      if (i !== start) items.push(current);
      const item = m!;
      current = [item.content];
      currentIndent = item.contentIndent;
      i += 1;
      continue;
    }

    if (!line.trim()) {
      // A blank line continues the list only if the next content belongs to it
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j += 1;
      if (j >= lines.length) break;
      const nextMatch = matchListItem(lines[j]);
      const nextIndent = indentWidth(/^[ \t]*/.exec(lines[j])![0]);
      if (isSibling(nextMatch) || (nextIndent >= base + 2 && !isBlockTokenLine(lines[j], ctx))) {
        for (let k = i; k < j; k += 1) current.push('');
        i = j;
        continue;
      }
      break;
    }

    const indent = indentWidth(/^[ \t]*/.exec(line)![0]);
    if (indent >= base + 2) {
      // Nested content (sub-lists, continuation paragraphs)
      current.push(dedent(line, Math.min(indent, currentIndent)));
      i += 1;
      continue;
    }

    // Lazy continuation of the item's last paragraph
    const prev = current[current.length - 1];
    if (prev !== undefined && prev.trim() && !startsBlock(lines, i, ctx)) {
      current.push(line.trim());
      i += 1;
      continue;
    }
    break;
  }
  items.push(current);

  const lis = items.map((body) => {
    const blocks = parseBlocks(body, ctx);
    const parts = blocks.map((b, idx) =>
      idx === 0 && b.type === 'p' ? b.html.replace(/^<p>([\s\S]*)<\/p>$/, '$1') : b.html);
    return `<li>${parts.join('')}</li>`;
  });

  const tag = first.ordered ? 'ol' : 'ul';
  const startAttr = first.ordered && first.start !== 1 ? ` start="${first.start}"` : '';
  return { html: `<${tag}${startAttr}>${lis.join('')}</${tag}>`, next: i };
}

function parseTable(lines: string[], start: number, ctx: RenderContext): { html: string; next: number } {
  const header = splitRow(lines[start]);
  const cols = header.length;
  let i = start + 2;
  const rows: string[][] = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !isBlockTokenLine(lines[i], ctx)) {
    const cells = splitRow(lines[i]);
    while (cells.length < cols) cells.push('');
    rows.push(cells.slice(0, cols));
    i += 1;
  }
  const thead = `<thead><tr>${header.map((c) => `<th scope="col">${renderInline(c, ctx)}</th>`).join('')}</tr></thead>`;
  const tbody = rows.length
    ? `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c, ctx)}</td>`).join('')}</tr>`).join('')}</tbody>`
    : '';
  return { html: `<table>${thead}${tbody}</table>`, next: i };
}

/**
 * Called once per top-level block with the line range it was parsed from
 * ([start, end) in the tokenized lines) and the blocks it produced (0 or 1).
 */
type BlockCallback = (start: number, end: number, produced: Block[]) => void;

function parseBlocks(lines: string[], ctx: RenderContext, onBlock?: BlockCallback): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }
    const start = i;
    const before = out.length;
    i = parseOneBlock(lines, i, ctx, out);
    if (onBlock) onBlock(start, i, out.slice(before));
  }
  return out;
}

/** Parse the block starting at the non-blank line `i` into `out`; returns the next line index. */
function parseOneBlock(lines: string[], start: number, ctx: RenderContext, out: Block[]): number {
  let i = start;
  const line = lines[i];

  // Block tokens (figures, descriptions, fenced code) on their own line
  const tokenOnly = TOKEN_ONLY_RE.exec(line);
  if (tokenOnly && isBlockToken(ctx.tokens[Number(tokenOnly[1])])) {
    const html = renderToken(ctx.tokens[Number(tokenOnly[1])], ctx);
    if (html) out.push({ type: 'other', html });
    return i + 1;
  }

  const heading = HEADING_RE.exec(line);
  if (heading) {
    const hashes = heading[1].length;
    const level = hashes <= 2 ? 4 : hashes === 3 ? 5 : 6;
    const text = (heading[2] || '').trim();
    if (text) out.push({ type: 'other', html: `<h${level}>${renderInline(text, ctx)}</h${level}>` });
    return i + 1;
  }

  if (HR_RE.test(line)) {
    out.push({ type: 'other', html: '<hr>' });
    return i + 1;
  }

  if (QUOTE_RE.test(line)) {
    const inner: string[] = [];
    while (i < lines.length && QUOTE_RE.test(lines[i])) {
      inner.push(lines[i].replace(/^[ \t]{0,3}> ?/, ''));
      i += 1;
    }
    out.push({ type: 'other', html: `<blockquote>${parseBlocks(inner, ctx).map((b) => b.html).join('')}</blockquote>` });
    return i;
  }

  if (isTableStart(lines, i)) {
    const { html, next } = parseTable(lines, i, ctx);
    out.push({ type: 'other', html });
    return next;
  }

  if (matchListItem(line)) {
    const { html, next } = parseList(lines, i, ctx);
    out.push({ type: 'other', html });
    return next;
  }

  // Paragraph: consecutive non-blank lines until another block starts
  const para: string[] = [line.replace(/^[ \t]+/, '')];
  i += 1;
  while (i < lines.length && lines[i].trim() && !startsBlock(lines, i, ctx)) {
    // Keep trailing spaces (hard breaks); drop leading indentation
    para.push(lines[i].replace(/^[ \t]+/, ''));
    i += 1;
  }
  // Trailing spaces only matter between lines
  para[para.length - 1] = para[para.length - 1].trimEnd();
  for (let k = 0; k < para.length - 1; k += 1) {
    if (!/[ \t]{2,}$/.test(para[k])) para[k] = para[k].trimEnd();
  }
  out.push({ type: 'p', html: `<p>${renderInline(para.join('\n'), ctx)}</p>` });
  return i;
}

/** Convert page Markdown to HTML. All text is escaped; only this builder emits tags. */
export function markdownToHtml(md: string, options: MarkdownOptions = {}): string {
  if (!md) return '';
  const ctx: RenderContext = { tokens: [], figures: options.figures || 'placeholder' };
  const text = tokenize(md, ctx);
  return parseBlocks(text.split('\n'), ctx).map((b) => b.html).join('\n');
}

/** One top-level block of page Markdown: its source text and the HTML it renders to. */
export interface MarkdownBlock {
  /** 0-based position among the page's top-level blocks (the `data-block` index). */
  index: number;
  /** The block's Markdown source (CRLF normalized, trailing whitespace trimmed). */
  source: string;
  /** Rendered HTML; '' for blocks that render to nothing (e.g. an empty heading). */
  html: string;
}

/**
 * Source map of a page: every top-level block with its Markdown source and HTML.
 * Joining the non-empty `html` values with '\n' gives exactly `markdownToHtml(md, options)`.
 * Block tokens (figures, descriptions, fenced code) always form their own block, so a
 * `[[FIGURE n]]` written mid-paragraph splits that paragraph into three blocks.
 */
export function markdownBlocks(md: string, options: MarkdownOptions = {}): MarkdownBlock[] {
  if (!md) return [];
  const ctx: RenderContext = { tokens: [], figures: options.figures || 'placeholder' };
  const lines = tokenize(md, ctx).split('\n');
  const blocks: MarkdownBlock[] = [];
  parseBlocks(lines, ctx, (start, end, produced) => {
    const source = rawOf(lines.slice(start, end).join('\n'), ctx).replace(/\s+$/, '');
    if (!source.trim()) return;
    blocks.push({ index: blocks.length, source, html: produced.map((b) => b.html).join('\n') });
  });
  return blocks;
}

/**
 * Page HTML for a conversion mode: inline-diagrams keeps figure placeholders (replaced by
 * the cropped images later); the other modes render figures as visible descriptions.
 */
export function buildPageHtml(md: string, conversionMode: string): string {
  return markdownToHtml(md, { figures: conversionMode === 'inline-diagrams' ? 'placeholder' : 'describe' });
}

// ---------------------------------------------------------------------------
// Helpers built on the same parser
// ---------------------------------------------------------------------------

const decodeEntities = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');

/** Plain text of a Markdown snippet (e.g. for document titles). Figures are dropped; math keeps its LaTeX. */
export function markdownToPlainText(md: string): string {
  const html = markdownToHtml(md, { figures: 'placeholder' });
  const text = html
    .replace(/<diagram-placeholder\b[^>]*>(?:<\/diagram-placeholder>)?/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|h[1-6]|li|blockquote|tr|div|pre|table|ul|ol)>/gi, '\n')
    .replace(/<\/t[hd]>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text)
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Remove fenced code so markers inside code samples are not treated as markers. */
const withoutFences = (md: string): string =>
  md.replace(/\r\n?/g, '\n').replace(FENCE_RE, '').replace(OPEN_FENCE_RE, '');

/** All `[[FIGURE n: ...]]` markers in document order (duplicates included). */
export function figureMarkers(md: string): FigureMarker[] {
  const out: FigureMarker[] = [];
  const text = withoutFences(md || '');
  for (const m of text.matchAll(MARKER_RE)) {
    if (m[1].toLowerCase() !== 'figure') continue;
    const body = FIGURE_BODY_RE.exec(m[2]);
    if (body) out.push({ index: Number(body[1]), description: cleanMarkerText(body[2]) });
  }
  return out;
}

/**
 * Rewrite `$$...$$` as `\[...\]` and `$...$` as `\(...\)` in the source, leaving
 * code (fenced and inline) and currency like "$5" untouched.
 */
export function normalizeMathDelimiters(md: string): string {
  if (!md) return md;
  const state: TokenState = { tokens: [] };
  let text = md.replace(/[\uE000\uE001]/g, '');
  text = text.replace(FENCE_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));
  text = text.replace(CODE_SPAN_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));
  text = text.replace(DISPLAY_BRACKET_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));
  text = text.replace(INLINE_PAREN_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));
  text = text.replace(DISPLAY_DOLLAR_RE, (_raw, inner: string) => `\\[${inner}\\]`);
  text = text.replace(INLINE_DOLLAR_RE, (_raw, inner: string) => `\\(${inner}\\)`);
  return rawOf(text, state);
}

/** Remove an outer ```markdown / ```md / ``` fence wrapped around the whole answer. */
export function stripOuterCodeFence(text: string): string {
  const t = (text || '').trim();
  const m = /^```[ \t]*(?:markdown|md|html)?[ \t]*\n([\s\S]*?)\n?```[ \t]*$/i.exec(t);
  if (m) return m[1].trim();
  // Still streaming: an opening ```markdown line without its closing fence yet
  const open = /^```[ \t]*(?:markdown|md)[ \t]*\n/i.exec(t);
  return open ? t.slice(open[0].length).trim() : t;
}

/** `\\(` `\\)` `\\[` `\\]`: exactly two backslashes (not part of a longer run) before a delimiter. */
const DOUBLED_DELIM_RE = /(?<!\\)\\\\([()[\]])/g;
/** A single-backslash math delimiter (not preceded by another backslash). */
const SINGLE_DELIM_RE = /(?<!\\)\\[()[\]]/;

/**
 * Some answers arrive with every math delimiter doubled (`\\( x \\)`, `\\[ ... \\]`), e.g.
 * when the model JSON-escapes its output. Collapse them to single delimiters, but only when
 * that is unambiguous: no single-backslash delimiter exists anywhere (outside code) and the
 * doubled openers/closers of each kind balance. `\\[2pt]` line breaks inside real math are
 * therefore left alone. Code (fenced and inline) is never touched.
 */
export function normalizeDoubledMathDelimiters(md: string): string {
  if (!md || !md.includes('\\\\')) return md;
  const state: TokenState = { tokens: [] };
  let text = md.replace(/[\uE000\uE001]/g, '');
  text = text.replace(FENCE_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));
  text = text.replace(CODE_SPAN_RE, (raw) => stash(state, { kind: 'escape', raw, char: '' }));

  // Hide the doubled ones, then check that no single delimiter remains.
  const counts: Record<string, number> = { '(': 0, ')': 0, '[': 0, ']': 0 };
  const withoutDoubled = text.replace(DOUBLED_DELIM_RE, (_m, c: string) => {
    counts[c] += 1;
    return '';
  });
  const total = counts['('] + counts[')'] + counts['['] + counts[']'];
  if (total === 0 || SINGLE_DELIM_RE.test(withoutDoubled) ||
    counts['('] !== counts[')'] || counts['['] !== counts[']']) {
    return md;
  }
  text = text.replace(DOUBLED_DELIM_RE, (_m, c: string) => `\\${c}`);
  return rawOf(text, state);
}

/** Raw model output -> page Markdown: outer code fence removed and `$` / doubled math delimiters normalized. */
export function cleanModelMarkdown(text: string): string {
  return normalizeMathDelimiters(normalizeDoubledMathDelimiters(stripOuterCodeFence(text || '')));
}

/**
 * Append a `[[FIGURE n: description]]` marker for every known figure whose marker is
 * missing from `md` (e.g. after an AI edit dropped it). Figures with index < 0 are ignored.
 */
export function restoreMissingFigures(md: string, figures: FigureMarker[]): { markdown: string; restored: number } {
  const present = new Set(figureMarkers(md).map((f) => f.index));
  const missing = figures.filter((f) => f.index >= 0 && !present.has(f.index));
  if (missing.length === 0) return { markdown: md, restored: 0 };
  const lines = missing.map((f) => {
    const desc = markerSafe(f.description);
    return desc ? `[[FIGURE ${f.index}: ${desc}]]` : `[[FIGURE ${f.index}]]`;
  });
  return { markdown: [md.trimEnd(), ...lines].filter(Boolean).join('\n\n'), restored: missing.length };
}

// ---------------------------------------------------------------------------
// Figure marker reconciliation
// ---------------------------------------------------------------------------

export interface ReconcileSelection {
  bounds: { ymin: number };
  alt?: string;
}

export interface ReconciledFigure {
  selectionIndex: number;
  /** Description from the marker (or the user's alt for inserted markers). */
  description: string;
  /** True when the model did not place this figure and it was inserted automatically. */
  needsReview: boolean;
}

export interface FigureReconcileResult {
  markdown: string;
  /** One entry per figure in document order. */
  figures: ReconciledFigure[];
  inserted: number;
  removed: number;
}

/** A complete FIGURE marker occupying a whole chunk. */
const FIGURE_CHUNK_RE = /^\[\[\s*FIGURE\b((?:[^\n]|\n(?![ \t]*\n))*?)\]\]$/i;

const markerSafe = (s: string): string => cleanMarkerText((s || '').replace(/\[\[|\]\]/g, ''));

/**
 * Make the figure markers agree with the diagram selections:
 * - a selection without a marker gets one, positioned by its `ymin` relative to the placed ones,
 * - markers with an unknown index are dropped,
 * - a repeated index keeps only the first marker.
 * Each marker ends up on its own block.
 */
export function reconcileFigureMarkers(md: string, selections: ReconcileSelection[]): FigureReconcileResult {
  // Put every FIGURE marker on its own block
  const normalized = (md || '')
    .replace(/\r\n?/g, '\n')
    .replace(MARKER_RE, (raw, keyword: string) =>
      keyword.toLowerCase() === 'figure' ? `\n\n${raw.trim()}\n\n` : raw)
    // No stray spaces left around the split points
    .replace(/[ \t]+\n\n\[\[/g, '\n\n[[')
    .replace(/\]\]\n\n[ \t]+/g, ']]\n\n')
    .trim();

  const chunks = normalized.split(/\n[ \t]*\n/).filter((c) => c.trim() !== '');

  const placeholders: { id: string; blockIndex: number }[] = [];
  const descriptions: string[] = [];
  const markerChunks: number[] = [];
  chunks.forEach((chunk, blockIndex) => {
    const m = FIGURE_CHUNK_RE.exec(chunk.trim());
    if (!m) return;
    const body = FIGURE_BODY_RE.exec(m[1]);
    placeholders.push({ id: body ? `diag-${body[1]}` : '', blockIndex });
    descriptions.push(body ? cleanMarkerText(body[2]) : '');
    markerChunks.push(blockIndex);
  });

  const { decisions, inserts } = reconcilePlaceholders(placeholders, selections, chunks.length);

  const removedChunks = new Set<number>();
  const keptAt = new Map<number, ReconciledFigure>();
  decisions.forEach((d, idx) => {
    if (d.action === 'remove') {
      removedChunks.add(markerChunks[idx]);
    } else {
      keptAt.set(markerChunks[idx], { selectionIndex: d.selectionIndex, description: descriptions[idx], needsReview: false });
    }
  });

  const out: string[] = [];
  const figures: ReconciledFigure[] = [];
  const emitInserts = (before: number) => {
    for (const ins of inserts) {
      if (ins.beforeBlock !== before) continue;
      const alt = markerSafe(selections[ins.selectionIndex]?.alt || '');
      out.push(alt ? `[[FIGURE ${ins.selectionIndex}: ${alt}]]` : `[[FIGURE ${ins.selectionIndex}]]`);
      figures.push({ selectionIndex: ins.selectionIndex, description: alt, needsReview: true });
    }
  };

  chunks.forEach((chunk, idx) => {
    emitInserts(idx);
    if (removedChunks.has(idx)) return;
    out.push(chunk);
    const kept = keptAt.get(idx);
    if (kept) figures.push(kept);
  });
  emitInserts(chunks.length);

  return { markdown: out.join('\n\n'), figures, inserted: inserts.length, removed: removedChunks.size };
}
