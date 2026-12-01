/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkdownExport, parseMarker, splitCode, toDollarMath } from '../src/lib/exportMarkdown.ts';
import { buildLatexExport, escapeLatex, inlineToLatex } from '../src/lib/exportLatex.ts';
import { buildLmsSnippet, inlineStyles, stripScripts } from '../src/lib/exportLms.ts';
import { buildExportHtml } from '../src/lib/export.ts';
import type { PageResult, StylingOptions } from '../src/lib/types.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const page = (markdown: string, extra: Partial<PageResult> = {}): PageResult => ({
  pageNumber: 1,
  imageBase64: PNG,
  markdown,
  htmlContent: '<p>page</p>',
  accessibilityIssues: [],
  diagrams: [{
    id: 'diag-0',
    originalBase64: PNG,
    editedBase64: '',
    alt: 'A graph',
    width: 60,
    title: 'Parabola',
    description: 'An upward parabola through the origin.',
  }],
  status: 'ok',
  ...extra,
} as unknown as PageResult);

const styling = {
  primaryColor: '#123456',
  fontFamily: 'Arial, sans-serif',
  fontSize: '16px',
  lineHeight: '1.6',
  contentMaxWidth: '800px',
} as unknown as StylingOptions;

const MD = [
  '## Topic',
  '',
  'Text \\(x^2\\) and `\\(code\\)`.',
  '',
  '[[FIGURE 0: a parabola]]',
  '',
  '[[DESCRIBE: a rough sketch]]',
  '',
  'Word [[illegible: foo]] here.',
].join('\n');

// ---- Markdown ----

test('parseMarker', () => {
  assert.deepEqual(parseMarker('FIGURE', ' 2: a cone'), { kind: 'figure', index: 2, description: 'a cone' });
  assert.deepEqual(parseMarker('illegible', ''), { kind: 'illegible', guess: '' });
  assert.equal(parseMarker('FIGURE', ' nope'), null);
});

test('toDollarMath skips code', () => {
  assert.equal(toDollarMath('a \\( x \\) b'), 'a $x$ b');
  assert.equal(toDollarMath('\\[y\\]'), '$$y$$');
  assert.equal(toDollarMath('`\\(x\\)`'), '`\\(x\\)`');
  assert.equal(splitCode('a `b` c').filter(s => s.code).length, 1);
});

test('markdown export embeds figures as data URIs', () => {
  const { markdown, files } = buildMarkdownExport({ pages: [page(MD)], docTitle: 'My Notes', conversionMode: 'inline-diagrams' });
  assert.equal(files.length, 0);
  assert.ok(markdown.startsWith('# My Notes\n'));
  assert.ok(markdown.includes(`![A graph](${PNG})`));
  assert.ok(markdown.includes('**Figure: Parabola**'));
  assert.ok(markdown.includes('> **Description:** An upward parabola through the origin.'));
  assert.ok(markdown.includes('> **Visual description:** a rough sketch'));
  assert.ok(markdown.includes('*[illegible: foo]*'));
  assert.ok(markdown.includes('Text $x^2$'));
  assert.ok(markdown.includes('`\\(code\\)`'));
  assert.ok(!markdown.includes('[['));
});

test('markdown export with figure files and bracket math', () => {
  const pages = [page(MD), page('Second \\(y\\)', { pageNumber: 2, diagrams: [] })];
  const { markdown, files } = buildMarkdownExport({ pages, docTitle: 'T', conversionMode: 'inline-diagrams', figures: 'files', math: 'brackets' });
  assert.deepEqual(files, [{ path: 'figures/page1-fig1.png', dataUrl: PNG }]);
  assert.ok(markdown.includes('![A graph](figures/page1-fig1.png)'));
  assert.ok(markdown.includes('<!-- Page 2 -->'));
  assert.ok(markdown.includes('\n---\n'));
  assert.ok(markdown.includes('Second \\(y\\)'));
});

test('markdown export skips failed pages and uses descriptions outside inline mode', () => {
  const pages = [page(MD), page('broken', { pageNumber: 2, status: 'error' } as Partial<PageResult>)];
  const { markdown } = buildMarkdownExport({ pages, docTitle: 'T', conversionMode: 'transcription' });
  assert.ok(!markdown.includes('broken'));
  assert.ok(!markdown.includes('![A graph]'));
  assert.ok(markdown.includes('> **Visual description:** a parabola'));
});

// ---- LaTeX ----

test('escapeLatex and inlineToLatex', () => {
  assert.equal(escapeLatex('a_b & {c} 50%'), 'a\\_b \\& \\{c\\} 50\\%');
  assert.equal(inlineToLatex('Cost is 50% of \\(x_1\\) **bold** and *it*.'), 'Cost is 50\\% of \\(x_1\\) \\textbf{bold} and \\emph{it}.');
  assert.equal(inlineToLatex('use `a_b`'), 'use \\texttt{a\\_b}');
  assert.equal(inlineToLatex('so $a_1$ holds'), 'so \\(a_1\\) holds');
  assert.equal(inlineToLatex('x [[illegible]] y'), 'x \\textit{[illegible]} y');
});

test('latex export: headings, lists, tables, figures', () => {
  const md = [
    '## Limits & Sums',
    '',
    '- item one',
    '  - nested $a_1$',
    '- item two',
    '',
    '1. first',
    '2. second',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '\\[ \\int_0^1 x\\,dx \\]',
    '',
    '[[FIGURE 0: a parabola]]',
  ].join('\n');
  const { tex, files } = buildLatexExport({ pages: [page(md)], docTitle: 'Calc & More', conversionMode: 'inline-diagrams' });
  assert.ok(tex.startsWith('\\documentclass'));
  assert.ok(tex.trimEnd().endsWith('\\end{document}'));
  assert.ok(tex.includes('\\title{Calc \\& More}'));
  assert.ok(tex.includes('\\section*{Limits \\& Sums}'));
  assert.equal(tex.split('\\begin{itemize}').length - 1, 2);
  assert.equal(tex.split('\\end{itemize}').length - 1, 2);
  assert.ok(tex.includes('\\item nested \\(a_1\\)'));
  assert.ok(tex.includes('\\begin{enumerate}'));
  assert.ok(tex.includes('\\begin{tabular}{|l|l|}'));
  assert.ok(tex.includes('\\textbf{a} & \\textbf{b}'));
  assert.ok(tex.includes('\\[ \\int_0^1 x\\,dx \\]'));
  assert.ok(tex.includes('\\includegraphics[width=0.60\\linewidth]{figures/page1-fig1.png}'));
  assert.ok(tex.includes('\\caption{Parabola}'));
  assert.ok(tex.includes('% Alt text: A graph'));
  assert.deepEqual(files, [{ path: 'figures/page1-fig1.png', dataUrl: PNG }]);
});

// ---- LMS snippet ----

test('stripScripts and inlineStyles', () => {
  assert.equal(stripScripts('<p onclick="x()">a</p><script>bad()</script><style>p{}</style>'), '<p>a</p>');
  const styled = inlineStyles('<p class="illegible" style="color: red">x</p>', styling);
  assert.ok(!styled.includes('class='));
  assert.ok(styled.includes('font-style: italic'));
  assert.ok(styled.includes('color: red'));
  const math = '<mjx-container class="MathJax"><svg><path d="M0"/></svg></mjx-container>';
  assert.equal(inlineStyles(math, styling), math);
});

test('LMS snippet is body-only with inline styles and no scripts', () => {
  const p = page('', {
    htmlContent: '<h4 class="topic">Topic</h4><p onclick="x()">Hi \\(x\\)</p><script>alert(1)</script>',
    diagrams: [],
  });
  const html = buildLmsSnippet({ pages: [p], docTitle: 'Notes <1>', conversionMode: 'transcription', stylingOptions: styling, sanitize: s => s });
  assert.ok(html.startsWith('<div style="'));
  assert.ok(!/<script|<style|<html|<head|onclick|class=/i.test(html));
  assert.ok(html.includes('<h2 style="color: #123456'));
  assert.ok(html.includes('Notes &lt;1&gt;'));
  assert.ok(html.includes('<h4 style="color: #123456'));
  assert.ok(html.includes('Hi \\(x\\)'));
  assert.ok(!html.includes('Page 1'));
});

// ---- Standalone export, pre-rendered math ----

test('buildExportHtml with pre-rendered math contains no script', () => {
  const p = page('', { htmlContent: '<p>Hi \\(x\\)</p>', diagrams: [] });
  const base = {
    pages: [p],
    docTitle: 'Doc',
    conversionMode: 'transcription',
    layout: 'continuous' as const,
    stylingOptions: styling,
    originalFileBase64: 'data:application/pdf;base64,AAAA',
    pdfFileName: 'x.pdf',
    sanitize: (s: string) => s,
  };
  const scripted = buildExportHtml(base);
  assert.ok(scripted.includes('<script'));

  const offline = buildExportHtml({
    ...base,
    math: 'prerendered',
    renderMath: (h: string) => ({ html: h.replace('\\(x\\)', '<mjx-container class="MathJax">X</mjx-container>'), css: 'mjx-container { display: inline-block; }' }),
  });
  assert.ok(!/<script/i.test(offline));
  assert.ok(offline.includes('<mjx-container class="MathJax">X</mjx-container>'));
  assert.ok(offline.includes('mjx-container { display: inline-block; }'));
  assert.ok(offline.includes('download-original-pdf-link'));
});
