/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExportHtml, deriveBaseFileName, renderPageHtml, type ExportOptions } from '../src/lib/export.ts';
import type { PageResult } from '../src/lib/types.ts';

const identity = (h: string) => h;

const page = (pageNumber: number, htmlContent: string, over: Partial<PageResult> = {}): PageResult => ({
  pageNumber,
  imageBase64: `data:image/jpeg;base64,PAGE${pageNumber}`,
  htmlContent,
  accessibilityIssues: [],
  diagrams: [],
  status: 'ok',
  ...over,
});

const options = (over: Partial<ExportOptions> = {}): ExportOptions => ({
  pages: [page(1, '<h4>1. Limits</h4><p>Hello</p>'), page(2, '<p>World</p>')],
  docTitle: 'Limits',
  conversionMode: 'transcription',
  layout: 'continuous',
  stylingOptions: { primaryColor: '#123456', fontFamily: 'serif', contentMaxWidth: '900px', lineHeight: '1.6', fontSize: '16px' },
  originalFileBase64: null,
  pdfFileName: 'Notes.pdf',
  sanitize: identity,
  ...over,
});

test('buildExportHtml produces a full document with the escaped title', () => {
  const html = buildExportHtml(options({ docTitle: '<script>x</script> & "y"' }));
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.endsWith('</html>'));
  assert.ok(html.includes('<title>&lt;script&gt;x&lt;/script&gt; &amp; &quot;y&quot; - Accessible Transcription</title>'));
  assert.ok(html.includes('<h1 class="doc-title">&lt;script&gt;x&lt;/script&gt; &amp; &quot;y&quot;</h1>'));
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(html.includes('--primary-color: #123456'));
});

test('buildExportHtml continuous layout flows all pages in one article', () => {
  const html = buildExportHtml(options());
  assert.ok(html.includes('<article class="continuous-document">'));
  assert.ok(html.includes('id="section-anchor-1"') && html.includes('id="section-anchor-2"'));
  assert.ok(html.includes('<p>Hello</p>') && html.includes('<p>World</p>'));
  assert.ok(!html.includes('id="page-title-1"'));
});

test('buildExportHtml paginated layout has page headings and the original page in transcription mode', () => {
  const html = buildExportHtml(options({ layout: 'paginated' }));
  assert.ok(html.includes('<h3 id="page-title-1">Page 1</h3>'));
  assert.ok(html.includes('<h3 id="page-title-2">Page 2</h3>'));
  assert.ok(html.includes('<img src="data:image/jpeg;base64,PAGE1" alt="Original handwritten page 1">'));
  assert.ok(!html.includes('<article class="continuous-document">'));
});

test('buildExportHtml side-by-side shows the original image next to the content', () => {
  const html = buildExportHtml(options({ conversionMode: 'side-by-side' }));
  assert.ok(html.includes('side-by-side-container'));
  assert.ok(html.includes('alt="Original handwritten section 1"'));
});

test('buildExportHtml links the original PDF only when provided', () => {
  assert.ok(!buildExportHtml(options()).includes('id="download-original-pdf-link"'));
  const html = buildExportHtml(options({ originalFileBase64: 'data:application/pdf;base64,QQ==', pdfFileName: 'My "Notes".pdf' }));
  assert.ok(html.includes('id="download-original-pdf-link"'));
  assert.ok(html.includes('download="My &quot;Notes&quot;.pdf"'));
});

test('buildExportHtml applies the sanitizer to page HTML', () => {
  const html = buildExportHtml(options({ sanitize: h => h.replace(/World/g, 'CLEAN') }));
  assert.ok(html.includes('<p>CLEAN</p>'));
});

test('renderPageHtml replaces diagram placeholders in inline-diagrams mode only', () => {
  const p = page(1, '<p>A</p><diagram-placeholder id="diag-x" alt="x"></diagram-placeholder>', {
    diagrams: [{ id: 'diag-x', originalBase64: 'data:image/png;base64,ORIG', editedBase64: 'data:image/png;base64,EDIT', alt: 'A graph', width: 80 }],
  });
  const inline = renderPageHtml(p, 'inline-diagrams', { selfStyled: true, sanitize: identity });
  assert.ok(inline.includes('data:image/png;base64,EDIT'));
  assert.ok(!inline.includes('<diagram-placeholder'));
  const plain = renderPageHtml(p, 'transcription', { sanitize: identity });
  assert.equal(plain, p.htmlContent);
});

test('deriveBaseFileName', () => {
  assert.equal(deriveBaseFileName('  My Notes.html ', 'x.pdf'), 'My Notes');
  assert.equal(deriveBaseFileName('Week1.PDF', 'x.pdf'), 'Week1');
  assert.equal(deriveBaseFileName('', 'lecture 3.pdf'), 'Accessible_lecture 3');
  assert.equal(deriveBaseFileName('   ', '.pdf'), 'Accessible_Document');
});
