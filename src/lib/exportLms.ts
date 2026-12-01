/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * LMS / Canvas HTML snippet: body-only HTML that can be pasted into a rich-content
 * editor's HTML view. No <html>/<head>, no <style>, no scripts and no reliance on
 * class names: every element that needs styling gets inline styles. Math is left
 * as \( \) / \[ \] (Canvas and most LMSs typeset it) unless a pre-renderer is passed.
 */

import { escapeHtml } from './html.ts';
import { renderPageHtml } from './export.ts';
import type { PageResult, StylingOptions } from './types.ts';

export interface LmsExportOptions {
  pages: PageResult[];
  docTitle: string;
  conversionMode: string;
  stylingOptions: StylingOptions;
  /** Override the sanitizer (tests); defaults to sanitizeHtml. */
  sanitize?: (html: string) => string;
  /** Optional math pre-renderer (e.g. renderMathInFragment) for LMSs without MathJax. */
  renderMath?: (html: string) => { html: string };
  /** Include a "Page N" heading per page (default: only when there are several pages). */
  pageHeadings?: boolean;
}

/** Inline styles per tag (keys are lower-case tag names). */
export const lmsTagStyles = (s: StylingOptions): Record<string, string> => ({
  h2: `color: ${s.primaryColor}; font-size: 1.6em; margin: 0 0 0.6em 0;`,
  h3: 'font-size: 1.1em; color: #555555; margin: 1.6em 0 0.6em 0; border-bottom: 1px solid #dddddd; padding-bottom: 0.2em;',
  h4: `color: ${s.primaryColor}; font-size: 1.3em; margin: 1.4em 0 0.5em 0;`,
  h5: 'font-size: 1.12em; margin: 1.2em 0 0.4em 0;',
  h6: 'font-size: 1em; font-style: italic; margin: 1em 0 0.4em 0;',
  p: 'margin: 0 0 0.9em 0;',
  ul: 'margin: 0 0 0.9em 1.4em; padding: 0;',
  ol: 'margin: 0 0 0.9em 1.4em; padding: 0;',
  li: 'margin: 0.2em 0;',
  blockquote: `margin: 1em 0; padding: 0.5em 1em; border-left: 4px solid ${s.primaryColor}; background: #f6f7f9;`,
  table: 'border-collapse: collapse; margin: 1em 0; max-width: 100%;',
  th: 'border: 1px solid #999999; padding: 6px 10px; background: #f0f0f0; text-align: left;',
  td: 'border: 1px solid #999999; padding: 6px 10px; vertical-align: top;',
  pre: 'background: #f4f4f4; padding: 0.8em; overflow-x: auto; border-radius: 4px;',
  code: 'font-family: Consolas, Menlo, monospace; font-size: 0.95em;',
  hr: 'border: 0; border-top: 1px solid #dddddd; margin: 2em 0;',
  img: 'max-width: 100%; height: auto;',
});

/** Inline styles for known classes from the page renderer. */
const CLASS_STYLES: Record<string, string> = {
  'visual-desc': 'margin: 1em 0; padding: 0.6em 0.9em; border: 1px dashed #888888; background: #fafafa;',
  illegible: 'color: #8a1c1c; font-style: italic;',
};

/**
 * Adds inline styles to opening tags (merged in front of any existing style) and
 * removes class attributes, which LMS editors usually strip anyway.
 */
export const inlineStyles = (html: string, s: StylingOptions): string => {
  const tagStyles = lmsTagStyles(s);
  return html.replace(/<([a-z][a-z0-9]*)(\s[^<>]*?)?(\/?)>/gi, (whole, tag: string, attrs: string | undefined, selfClose: string) => {
    const name = tag.toLowerCase();
    let a = attrs || '';
    let extra = tagStyles[name] || '';
    const cls = /\sclass\s*=\s*("([^"]*)"|'([^']*)')/i.exec(a);
    if (cls) {
      const classes = (cls[2] ?? cls[3] ?? '').split(/\s+/);
      for (const c of classes) if (CLASS_STYLES[c]) extra += ` ${CLASS_STYLES[c]}`;
      // MathJax output needs its classes/attributes; leave math markup untouched
      if (!/^mjx-/.test(name)) a = a.replace(cls[0], '');
    }
    if (/^mjx-|^svg$|^path$|^g$|^use$|^defs$|^rect$|^math$/.test(name)) return whole;
    extra = extra.trim();
    if (!extra) return `<${tag}${a}${selfClose}>`;
    const style = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(a);
    if (style) {
      const existing = style[2] ?? style[3] ?? '';
      a = a.replace(style[0], ` style="${extra} ${existing.replace(/"/g, '&quot;')}"`);
    } else {
      a = `${a} style="${extra}"`;
    }
    return `<${tag}${a}${selfClose}>`;
  });
};

/** Removes anything script-like that must never be pasted into an LMS. */
export const stripScripts = (html: string): string =>
  html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');

/** Body-only HTML snippet for pasting into Canvas or another LMS. */
export const buildLmsSnippet = (o: LmsExportOptions): string => {
  const s = o.stylingOptions;
  const pages = o.pages.filter(p => (p.status ?? 'ok') === 'ok');
  const headings = o.pageHeadings ?? pages.length > 1;
  const parts: string[] = [`<h2>${escapeHtml(o.docTitle || 'Untitled Document')}</h2>`];
  for (const page of pages) {
    let html = renderPageHtml(page, o.conversionMode, { selfStyled: true, sanitize: o.sanitize });
    if (o.renderMath) html = o.renderMath(html).html;
    if (headings) parts.push(`<h3>Page ${page.pageNumber}</h3>`);
    parts.push(html);
  }
  const wrapperStyle = `font-family: ${s.fontFamily}; font-size: ${s.fontSize}; line-height: ${s.lineHeight}; max-width: ${s.contentMaxWidth}; color: #1a1a1a;`;
  const inner = inlineStyles(stripScripts(parts.join('\n')), s);
  return `<div style="${wrapperStyle.replace(/"/g, "'")}">\n${inner}\n</div>\n`;
};
