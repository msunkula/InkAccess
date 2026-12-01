/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Document output: per-page HTML rendering (diagram placeholders -> images, sanitized)
 * and the single standalone export document builder used by Download / Open Full View.
 * Pure string building (no DOM needed when a `sanitize` function is supplied), so the
 * page renderer can later be swapped for a Markdown-based one without touching the UI.
 */

import { escapeAttr, escapeHtml } from './html.ts';
import { sanitizeHtml } from './sanitize.ts';
import { renderDiagramHtml, renderFigureRow, renderPlaceholdersWithRows } from './diagrams.ts';
import { getTemplateCss } from './templateCss.ts';
import type { StylingOptions, DiagramData, PageResult, LayoutFormat } from './types.ts';

export interface RenderPageOptions {
  /** Inline styles on diagram figures (standalone export / copied HTML) instead of app CSS classes. */
  selfStyled?: boolean;
  /** Sanitizer for the model HTML; defaults to sanitizeHtml (DOMPurify in the browser). */
  sanitize?: (html: string) => string;
}

/** Page HTML with diagram placeholders replaced by their (edited) images, then sanitized. */
export const renderPageHtml = (
  page: Pick<PageResult, 'htmlContent' | 'diagrams'>,
  conversionMode: string,
  options: RenderPageOptions = {}
): string => {
  const { selfStyled = false, sanitize = sanitizeHtml } = options;
  let pageHtml = page.htmlContent;
  if (conversionMode === 'inline-diagrams' && page.diagrams && page.diagrams.length > 0) {
    // Figures that share a rowId and sit next to each other are grouped side by side
    pageHtml = renderPlaceholdersWithRows<DiagramData>(
      pageHtml,
      page.diagrams,
      (diag, inRow) => renderDiagramHtml(diag, { selfStyled, inRow }),
      inner => renderFigureRow(inner, { selfStyled })
    );
  }
  return sanitize(pageHtml);
};

/**
 * Document title from the first line of the first page (raw text; escape before output).
 * Parsed with DOMParser (inert document) so model HTML never executes.
 */
export const extractDocTitle = (firstPageHtml: string): string => {
  if (typeof DOMParser === 'undefined') return 'Untitled Document';
  const titleDoc = new DOMParser().parseFromString(firstPageHtml, 'text/html');
  const firstBlock = titleDoc.body.querySelector('h1, h2, h3, h4, h5, h6, p, li');
  const titleSource = (firstBlock?.textContent || titleDoc.body.textContent || '').trim();
  const firstLine = titleSource.split('\n')[0].replace(/\s+/g, ' ').trim() || 'Untitled Document';
  return firstLine.length > 100 ? firstLine.substring(0, 100) + '...' : firstLine;
};

/** Base filename without extension, from the user's custom name or the uploaded file name (PDF or image). */
export const deriveBaseFileName = (customFileName: string, originalFileName: string): string => {
  let baseFileName = customFileName.trim();
  if (baseFileName) {
    baseFileName = baseFileName.replace(/\.(html|pdf)$/i, '');
  } else {
    const cleanOriginal = originalFileName.replace(/\.(pdf|png|jpe?g|webp|gif|bmp)$/i, '').trim();
    baseFileName = `Accessible_${cleanOriginal || 'Document'}`;
  }
  return baseFileName;
};

/**
 * How math is delivered in the exported file:
 * - 'script' (default): formulas stay as LaTeX and MathJax is loaded when the file is opened
 *   (needs a network connection to the MathJax CDN);
 * - 'prerendered': formulas are rendered to SVG at export time (via `renderMath`), so the
 *   file contains no script at all and works fully offline.
 */
export type ExportMathMode = 'script' | 'prerendered';

export interface ExportOptions {
  /** Successfully converted pages, in order. */
  pages: PageResult[];
  /** Raw (unescaped) document title. */
  docTitle: string;
  conversionMode: string;
  layout: LayoutFormat;
  stylingOptions: StylingOptions;
  /** Original PDF as a data URL, embedded as a download link when present. */
  originalFileBase64: string | null;
  pdfFileName: string;
  /** Override the page sanitizer (tests); defaults to sanitizeHtml. */
  sanitize?: (html: string) => string;
  /** Math delivery; 'prerendered' requires `renderMath`. */
  math?: ExportMathMode;
  /** Pre-renderer for 'prerendered' math (e.g. renderMathInFragment from mathRender.ts). */
  renderMath?: (html: string) => { html: string; css: string };
}

const MATHJAX_SCRIPTS = `
    <script>
        window.MathJax = {
            tex: {
                inlineMath: [['\\\\(', '\\\\)']],
                displayMath: [['\\\\[', '\\\\]']]
            },
            options: {
                enableAssistiveMml: true
            }
        };
    </script>
    <script src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml-full.js" crossorigin="anonymous"></script>`;

const PDF_NAME_SCRIPT = `
    <script>
        // Ensure PDF download matches the exact HTML filename even if renamed locally
        (function() {
            try {
                var path = window.location.pathname || '';
                var fileName = path.substring(path.lastIndexOf('/') + 1);
                if (fileName && fileName.indexOf('.html') !== -1) {
                    var base = fileName.replace(/\\.html$/i, '');
                    var pdfLink = document.getElementById('download-original-pdf-link');
                    if (pdfLink && base) {
                        pdfLink.setAttribute('download', base + '.pdf');
                        pdfLink.setAttribute('title', 'Download Original PDF');
                    }
                }
            } catch (e) {}
        })();
    </script>`;

/** The complete standalone, accessible HTML document. */
export const buildExportHtml = (o: ExportOptions): string => {
  const { conversionMode, stylingOptions, originalFileBase64, pdfFileName } = o;
  const docTitle = escapeHtml(o.docTitle);
  const prerender = o.math === 'prerendered' && typeof o.renderMath === 'function';
  let mathCss = '';

  // Process pages HTML replacing diagram placeholders with actual edited base64 images, then sanitize
  const processedPageHtmls = o.pages.map(res => {
    let html = renderPageHtml(res, conversionMode, { selfStyled: true, sanitize: o.sanitize });
    if (prerender) {
      // Rendered after sanitizing: the SVG comes from MathJax, not from the model
      const rendered = o.renderMath(html);
      html = rendered.html;
      if (rendered.css && !mathCss) mathCss = rendered.css;
    }
    return {
      pageNumber: res.pageNumber,
      html,
      imageBase64: escapeAttr(res.imageBase64)
    };
  });

  const isContinuous = o.layout === 'continuous';

  const fullHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${docTitle} - Accessible Transcription</title>${prerender ? '' : MATHJAX_SCRIPTS}
    <style>
        ${getTemplateCss(stylingOptions)}
        ${isContinuous ? `
        .continuous-document {
            line-height: 1.7;
        }
        .continuous-document h2, .continuous-document h3 {
            margin-top: 1.8em;
            margin-bottom: 0.6em;
        }
        ` : ''}
        ${mathCss ? mathCss.replace(/<\/style/gi, '<\\/style') : ''}
    </style>
</head>
<body>
    <div class="main-wrapper">
        <main id="main-content" role="main">
            <header class="doc-header">
                <div style="flex: 1;">
                    <h1 class="doc-title">${docTitle}</h1>
                </div>
                ${originalFileBase64 ? `
                <a href="${escapeAttr(originalFileBase64)}" download="${escapeAttr(pdfFileName)}" id="download-original-pdf-link" class="download-original-btn" title="Download Original PDF">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Original PDF
                </a>
                ` : ''}
            </header>

            ${isContinuous ? `
            <article class="continuous-document">
                ${processedPageHtmls.map(item => `
                    <div id="section-anchor-${item.pageNumber}" class="section-block" style="margin-bottom: 2rem;">
                        ${conversionMode === 'side-by-side' ? `
                        <div class="side-by-side-container">
                            <div class="side-by-side-image">
                                <img src="${item.imageBase64}" alt="Original handwritten section ${item.pageNumber}">
                            </div>
                            <div class="page-content">
                                ${item.html}
                            </div>
                        </div>
                        ` : `
                        <div class="page-content">
                            ${item.html}
                        </div>
                        `}
                    </div>
                `).join('')}
            </article>
            ` : `
            ${processedPageHtmls.map((item, idx) => `
                <section id="section-anchor-${item.pageNumber}" aria-labelledby="page-title-${item.pageNumber}">
                    <h3 id="page-title-${item.pageNumber}">Page ${item.pageNumber}</h3>
                    ${conversionMode === 'side-by-side' ? `
                    <div class="side-by-side-container">
                    <div class="side-by-side-image">
                        <img src="${item.imageBase64}" alt="Original handwritten page ${item.pageNumber}">
                    </div>
                    <div class="page-content">
                        ${item.html}
                    </div>
                    </div>
                    ` : `
                    ${conversionMode === 'transcription' ? `
                    <figure>
                        <img src="${item.imageBase64}" alt="Original handwritten page ${item.pageNumber}">
                        <figcaption><strong>Original handwritten page ${item.pageNumber}</strong></figcaption>
                    </figure>
                    ` : ''}
                    <div class="page-content">
                        ${item.html}
                    </div>
                    `}
                    ${idx < processedPageHtmls.length - 1 ? '<hr style="margin: 60px 0; border: 0; border-top: 1px solid #eee;">' : ''}
                </section>
            `).join('')}
            `}
        </main>
    </div>${prerender ? '' : PDF_NAME_SCRIPT}
</body>
</html>
    `.trim();

  return fullHtml;
};
