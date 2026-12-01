/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Markdown export built from each page's Markdown source. Figure markers become
 * images (embedded as data URIs, or as separate files for a ZIP bundle) followed
 * by their title / caption / description; description-only markers become
 * blockquotes; math is kept as LaTeX ($ / $$ by default, which most Markdown
 * renderers understand, or the original \( \) / \[ \]).
 */

import type { DiagramData, PageResult } from './types.ts';
import { dataUrlExtension } from './zip.ts';

export type FigureOutput = 'data-uri' | 'files';
export type MathDelimiters = 'dollars' | 'brackets';

export interface MarkdownExportOptions {
  pages: PageResult[];
  docTitle: string;
  conversionMode: string;
  /** 'data-uri' (default): one self-contained .md; 'files': images listed in `files` under `figures/`. */
  figures?: FigureOutput;
  math?: MathDelimiters;
}

export interface ExportFile {
  /** Relative path (e.g. "figures/page1-fig1.png"). */
  path: string;
  dataUrl: string;
}

export interface MarkdownExportResult {
  markdown: string;
  files: ExportFile[];
}

/** Same marker grammar as the page renderer (markdown.ts). */
export const EXPORT_MARKER_RE = /\[\[\s*(FIGURE|DESCRIBE|illegible)\b((?:[^\n]|\n(?![ \t]*\n))*?)\]\](?!\])/gi;
const FIGURE_BODY_RE = /^\s*(\d+)\s*(?:[:\-\u2013\u2014]\s*([\s\S]*?))?\s*$/;
const TEXT_BODY_RE = /^\s*(?::\s*([\s\S]*?))?\s*$/;

export type ParsedMarker =
  | { kind: 'figure'; index: number; description: string }
  | { kind: 'describe'; description: string }
  | { kind: 'illegible'; guess: string };

const clean = (s: string | undefined) => (s || '').replace(/\s+/g, ' ').trim();

/** Parses one marker match (keyword + body) or returns null when malformed. */
export const parseMarker = (keyword: string, body: string): ParsedMarker | null => {
  const kw = keyword.toLowerCase();
  if (kw === 'figure') {
    const m = FIGURE_BODY_RE.exec(body);
    return m ? { kind: 'figure', index: Number(m[1]), description: clean(m[2]) } : null;
  }
  const m = TEXT_BODY_RE.exec(body);
  if (!m) return null;
  return kw === 'describe'
    ? { kind: 'describe', description: clean(m[1]) }
    : { kind: 'illegible', guess: clean(m[1]) };
};

/** The diagram for marker index n: the one with id "diag-n", else the n-th diagram. */
export const figureForIndex = (page: Pick<PageResult, 'diagrams'>, index: number): DiagramData | undefined => {
  const list = page.diagrams || [];
  return list.find(d => d.id === `diag-${index}`) ?? list[index];
};

/** Image source of a diagram (edited image preferred). */
export const diagramImage = (d: DiagramData | undefined): string => (d ? d.editedBase64 || d.originalBase64 || '' : '');

/** Splits text into code (fenced / inline) and non-code segments so math edits skip code. */
export const splitCode = (md: string): { code: boolean; text: string }[] => {
  const out: { code: boolean; text: string }[] = [];
  const re = /(^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]{0,3}\2[ \t]*$)|(`+)(?!`)[^\n]*?[^`]\3(?!`)/gm;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m.index > last) out.push({ code: false, text: md.slice(last, m.index) });
    out.push({ code: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < md.length) out.push({ code: false, text: md.slice(last) });
  return out;
};

/** \( \) -> $ $ and \[ \] -> $$ $$ outside code. */
export const toDollarMath = (md: string): string =>
  splitCode(md).map(seg => seg.code ? seg.text : seg.text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `$$${inner}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`)
  ).join('');

/** Escapes text placed inside Markdown image alt / link text. */
const escapeAlt = (s: string) => s.replace(/[[\]\\]/g, m => `\\${m}`).replace(/\s+/g, ' ').trim();

const quoteBlock = (label: string, text: string) => `> **${label}:** ${text}`;

/** Markdown for one page (no title), collecting figure files when requested. */
export const pageToMarkdown = (
  page: PageResult,
  conversionMode: string,
  figures: FigureOutput,
  files: ExportFile[]
): string => {
  const md = page.markdown ?? '';
  let figureCount = 0;
  return md.replace(EXPORT_MARKER_RE, (raw, keyword: string, body: string) => {
    const marker = parseMarker(keyword, body);
    if (!marker) return raw;
    if (marker.kind === 'illegible') {
      return marker.guess ? `*[illegible: ${marker.guess}]*` : '*[illegible]*';
    }
    if (marker.kind === 'describe') {
      return marker.description ? `\n\n${quoteBlock('Visual description', marker.description)}\n\n` : '';
    }
    const diag = conversionMode === 'inline-diagrams' ? figureForIndex(page, marker.index) : undefined;
    const src = diagramImage(diag);
    if (!diag || !src) {
      return marker.description ? `\n\n${quoteBlock('Visual description', marker.description)}\n\n` : '';
    }
    figureCount++;
    let ref = src;
    if (figures === 'files') {
      const path = `figures/page${page.pageNumber}-fig${figureCount}.${dataUrlExtension(src)}`;
      files.push({ path, dataUrl: src });
      ref = path;
    }
    const alt = escapeAlt(diag.alt || marker.description || `Figure ${figureCount}`);
    const parts = [`![${alt}](${ref})`];
    if (diag.title) parts.push(`**Figure: ${clean(diag.title)}**`);
    if (diag.caption) parts.push(`*${clean(diag.caption)}*`);
    const description = clean(diag.description) || marker.description;
    if (description) parts.push(quoteBlock('Description', description));
    return `\n\n${parts.join('\n\n')}\n\n`;
  }).replace(/\n{3,}/g, '\n\n').trim();
};

/** The whole document as Markdown. */
export const buildMarkdownExport = (o: MarkdownExportOptions): MarkdownExportResult => {
  const figures = o.figures ?? 'data-uri';
  const files: ExportFile[] = [];
  const blocks: string[] = [`# ${clean(o.docTitle) || 'Untitled Document'}`];
  const pages = o.pages.filter(p => (p.status ?? 'ok') === 'ok' && (p.markdown ?? '').trim());
  pages.forEach((page, i) => {
    if (pages.length > 1) blocks.push(`<!-- Page ${page.pageNumber} -->`);
    blocks.push(pageToMarkdown(page, o.conversionMode, figures, files));
    if (i < pages.length - 1) blocks.push('---');
  });
  let markdown = blocks.join('\n\n') + '\n';
  if ((o.math ?? 'dollars') === 'dollars') markdown = toDollarMath(markdown);
  return { markdown, files };
};
