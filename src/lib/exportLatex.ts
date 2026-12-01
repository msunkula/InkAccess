/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * LaTeX (.tex) export built from each page's Markdown source. Covers the subset
 * our pages use: headings, paragraphs, nested lists, block quotes, pipe tables,
 * code, rules, bold / italic, math (kept verbatim) and the [[...]] markers.
 * Figures reference image files (figures/pageN-figM.ext) that ship alongside the
 * .tex in a ZIP; alt text is kept as a comment and in the description.
 */

import type { PageResult } from './types.ts';
import { dataUrlExtension } from './zip.ts';
import { diagramImage, EXPORT_MARKER_RE, figureForIndex, parseMarker, type ExportFile } from './exportMarkdown.ts';

export interface LatexExportOptions {
  pages: PageResult[];
  docTitle: string;
  conversionMode: string;
}

export interface LatexExportResult {
  tex: string;
  files: ExportFile[];
}

const SPECIALS: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '$': '\\$',
  '&': '\\&',
  '#': '\\#',
  '^': '\\textasciicircum{}',
  '_': '\\_',
  '%': '\\%',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
};

/** Escapes LaTeX special characters in plain text. */
export const escapeLatex = (s: string): string => s.replace(/[\\{}$&#^_%~<>]/g, ch => SPECIALS[ch]);

const T_OPEN = '\uE000';
const T_CLOSE = '\uE001';
const B_OPEN = '\uE002';
const B_CLOSE = '\uE003';
const I_OPEN = '\uE004';
const I_CLOSE = '\uE005';

/** Converts inline Markdown (one paragraph / cell / item) to LaTeX. */
export const inlineToLatex = (text: string): string => {
  const tokens: string[] = [];
  const stash = (latex: string) => { tokens.push(latex); return `${T_OPEN}${tokens.length - 1}${T_CLOSE}`; };

  let s = text.replace(/[\uE000-\uE005]/g, '');
  // Code spans
  s = s.replace(/(`+)(?!`)([^\n]*?[^`])\1(?!`)/g, (_m, _t: string, code: string) => stash(`\\texttt{${escapeLatex(code.trim())}}`));
  // Inline markers (block markers are handled by the block parser)
  s = s.replace(EXPORT_MARKER_RE, (raw, kw: string, body: string) => {
    const m = parseMarker(kw, body);
    if (!m) return raw;
    if (m.kind === 'illegible') return stash(m.guess ? `\\textit{[illegible: ${escapeLatex(m.guess)}]}` : '\\textit{[illegible]}');
    const desc = m.description;
    return desc ? stash(`\\textit{Visual description:} ${escapeLatex(desc)}`) : '';
  });
  // Math, verbatim
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => stash(`\\[${inner}\\]`));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (m) => stash(m));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (m) => stash(m));
  s = s.replace(/(?<![\\$\w])\$(?=\S)([^$\n]+?)(?<=[^\s\\])\$(?![\d$])/g, (_m, inner: string) => stash(`\\(${inner}\\)`));
  // Markdown backslash escapes
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|>~<$])/g, (_m, ch: string) => stash(escapeLatex(ch)));
  // Emphasis
  s = s.replace(/\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/g, `${B_OPEN}$1${B_CLOSE}`);
  s = s.replace(/__(?=\S)([\s\S]+?)(?<=\S)__/g, `${B_OPEN}$1${B_CLOSE}`);
  s = s.replace(/\*(?=\S)([^*\n]+?)(?<=\S)\*/g, `${I_OPEN}$1${I_CLOSE}`);
  s = s.replace(/(?<![\w])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w])/g, `${I_OPEN}$1${I_CLOSE}`);
  // Hard line breaks (two trailing spaces)
  s = s.replace(/ {2,}\n/g, `${stash('\\\\')}\n`);

  s = escapeLatex(s)
    .replace(new RegExp(B_OPEN, 'g'), '\\textbf{')
    .replace(new RegExp(I_OPEN, 'g'), '\\emph{')
    .replace(new RegExp(`[${B_CLOSE}${I_CLOSE}]`, 'g'), '}');
  const restore = (v: string): string => v.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => restore(tokens[Number(i)] ?? ''));
  return restore(s);
};

const HEADING_RE = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const LIST_RE = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/;
const RULE_RE = /^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const FIGURE_LINE_RE = /^\s*\[\[\s*(FIGURE|DESCRIBE)\b[\s\S]*\]\]\s*$/i;

const splitRow = (line: string): string[] => {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|') && !l.endsWith('\\|')) l = l.slice(0, -1);
  return l.split(/(?<!\\)\|/).map(c => c.trim());
};

const indentWidth = (s: string) => s.replace(/\t/g, '    ').length;

interface Ctx {
  page: PageResult;
  conversionMode: string;
  files: ExportFile[];
  figureCount: number;
}

const figureLatex = (raw: string, ctx: Ctx): string => {
  const out: string[] = [];
  raw.replace(EXPORT_MARKER_RE, (m, kw: string, body: string) => {
    const marker = parseMarker(kw, body);
    if (!marker || marker.kind === 'illegible') return m;
    if (marker.kind === 'describe') {
      if (marker.description) out.push(`\\begin{quote}\n\\textit{Visual description:} ${inlineToLatex(marker.description)}\n\\end{quote}`);
      return m;
    }
    const diag = ctx.conversionMode === 'inline-diagrams' ? figureForIndex(ctx.page, marker.index) : undefined;
    const src = diagramImage(diag);
    if (!diag || !src) {
      if (marker.description) out.push(`\\begin{quote}\n\\textit{Visual description:} ${inlineToLatex(marker.description)}\n\\end{quote}`);
      return m;
    }
    ctx.figureCount++;
    const path = `figures/page${ctx.page.pageNumber}-fig${ctx.figureCount}.${dataUrlExtension(src)}`;
    ctx.files.push({ path, dataUrl: src });
    const width = Math.min(1, Math.max(0.1, (diag.width || 60) / 100)).toFixed(2);
    const caption = diag.title || diag.caption || '';
    const lines = [
      '\\begin{figure}[htbp]',
      '\\centering',
      `% Alt text: ${(diag.alt || marker.description || '').replace(/\s+/g, ' ').trim()}`,
      `\\includegraphics[width=${width}\\linewidth]{${path}}`,
    ];
    if (caption) lines.push(`\\caption{${inlineToLatex(caption)}}`);
    lines.push('\\end{figure}');
    out.push(lines.join('\n'));
    const description = diag.description || marker.description;
    if (description) out.push(`\\begin{quote}\n\\textit{Description:} ${inlineToLatex(description)}\n\\end{quote}`);
    return m;
  });
  return out.join('\n\n');
};

/** Converts block-level Markdown to LaTeX. */
const blocksToLatex = (md: string, ctx: Ctx): string => {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      out.push(inlineToLatex(para.join('\n').trim()));
      para = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      flushPara();
      const marker = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++]);
      i++;
      out.push(`\\begin{verbatim}\n${body.join('\n')}\n\\end{verbatim}`);
      continue;
    }

    if (!line.trim()) { flushPara(); i++; continue; }

    // Display math block spanning lines on its own
    if (/^\s*(\\\[|\$\$)/.test(line) && para.length === 0) {
      const close = line.trim().startsWith('$$') ? '$$' : '\\]';
      const body: string[] = [line];
      const startsAndEnds = line.trim().length > 2 && line.trim().endsWith(close) && line.trim() !== close;
      i++;
      if (!startsAndEnds) {
        while (i < lines.length) {
          body.push(lines[i]);
          if (lines[i].trim().endsWith(close)) { i++; break; }
          i++;
        }
      }
      out.push(inlineToLatex(body.join('\n').trim()));
      continue;
    }

    // Figure / description markers on their own line(s)
    if (FIGURE_LINE_RE.test(line)) {
      flushPara();
      const fig = figureLatex(line, ctx);
      if (fig) out.push(fig);
      i++;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushPara();
      const level = heading[1].length;
      const cmd = level <= 2 ? 'section*' : level === 3 ? 'subsection*' : 'subsubsection*';
      out.push(`\\${cmd}{${inlineToLatex(heading[2])}}`);
      i++;
      continue;
    }

    if (RULE_RE.test(line) && para.length === 0) {
      out.push('\\medskip\\noindent\\rule{\\linewidth}{0.4pt}\\medskip');
      i++;
      continue;
    }

    // Block quote
    if (/^\s*>/.test(line)) {
      flushPara();
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`\\begin{quote}\n${blocksToLatex(body.join('\n'), ctx)}\n\\end{quote}`);
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flushPara();
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      const cols = Math.max(header.length, ...rows.map(r => r.length));
      const fmt = `|${'l|'.repeat(cols)}`;
      const row = (cells: string[], bold: boolean) =>
        Array.from({ length: cols }, (_, c) => {
          const v = inlineToLatex(cells[c] ?? '');
          return bold && v ? `\\textbf{${v}}` : v;
        }).join(' & ') + ' \\\\ \\hline';
      out.push([
        '\\begin{center}',
        `\\begin{tabular}{${fmt}}`,
        '\\hline',
        row(header, true),
        ...rows.map(r => row(r, false)),
        '\\end{tabular}',
        '\\end{center}',
      ].join('\n'));
      continue;
    }

    // Lists (nested by indentation)
    if (LIST_RE.test(line)) {
      flushPara();
      const stack: { indent: number; env: string }[] = [];
      const res: string[] = [];
      while (i < lines.length) {
        const l = lines[i];
        const m = LIST_RE.exec(l);
        if (m) {
          const indent = indentWidth(m[1]);
          const env = /\d/.test(m[2]) ? 'enumerate' : 'itemize';
          while (stack.length && indent < stack[stack.length - 1].indent) res.push(`\\end{${stack.pop().env}}`);
          const top = stack[stack.length - 1];
          if (!top || indent > top.indent) {
            stack.push({ indent, env });
            res.push(`\\begin{${env}}`);
          } else if (top.env !== env) {
            res.push(`\\end{${stack.pop().env}}`);
            stack.push({ indent, env });
            res.push(`\\begin{${env}}`);
          }
          res.push(`\\item ${inlineToLatex(m[3])}`);
          i++;
        } else if (l.trim() && /^\s+/.test(l) && stack.length) {
          // Continuation line of the previous item
          res[res.length - 1] += ` ${inlineToLatex(l.trim())}`;
          i++;
        } else {
          break;
        }
      }
      while (stack.length) res.push(`\\end{${stack.pop().env}}`);
      out.push(res.join('\n'));
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();
  return out.join('\n\n');
};

/** Converts one page's Markdown to LaTeX body text (figures collected into `files`). */
export const pageToLatex = (page: PageResult, conversionMode: string, files: ExportFile[]): string =>
  blocksToLatex(page.markdown ?? '', { page, conversionMode, files, figureCount: 0 });

/** A complete, compilable .tex document. */
export const buildLatexExport = (o: LatexExportOptions): LatexExportResult => {
  const files: ExportFile[] = [];
  const pages = o.pages.filter(p => (p.status ?? 'ok') === 'ok' && (p.markdown ?? '').trim());
  const body = pages.map((page, idx) => {
    const parts = [`% ---- Page ${page.pageNumber} ----`, pageToLatex(page, o.conversionMode, files)];
    if (idx < pages.length - 1) parts.push('\\bigskip');
    return parts.join('\n\n');
  }).join('\n\n');
  const title = inlineToLatex((o.docTitle || 'Untitled Document').replace(/\s+/g, ' ').trim());
  const tex = [
    '\\documentclass[11pt]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage{amsmath,amssymb,amsthm}',
    '\\usepackage{graphicx}',
    '\\usepackage[margin=1in]{geometry}',
    '\\usepackage[hidelinks]{hyperref}',
    '\\setlength{\\parskip}{0.6em}',
    '\\setlength{\\parindent}{0pt}',
    `\\title{${title}}`,
    '\\date{}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '',
    body,
    '',
    '\\end{document}',
    '',
  ].join('\n');
  return { tex, files };
};
