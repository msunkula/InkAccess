/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Sanitizer for model-generated HTML before it is injected into the page
 * (dangerouslySetInnerHTML) or written into the exported document.
 *
 * Keeps what the notes need: semantic HTML, tables, MathML, MathJax delimiters in
 * text, inline styles on our own diagram blocks, `data:` image sources and the
 * `<diagram-placeholder>` custom element with its id/alt/coordinate attributes.
 * Strips scripts, event handlers, javascript: URLs, forms and embedded frames.
 */

import DOMPurify from 'dompurify';
import { escapeHtml } from './html.ts';

const SANITIZE_CONFIG = {
  // figure/figcaption/details/summary carry the semantic diagram markup (diagrams.ts)
  ADD_TAGS: ['diagram-placeholder', 'figure', 'figcaption', 'details', 'summary'],
  ADD_ATTR: ['ymin', 'xmin', 'ymax', 'xmax', 'alt', 'id', 'open'],
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'base', 'meta', 'link'],
  ALLOW_DATA_ATTR: true,
};

/** True when a DOM is available and DOMPurify can actually sanitize. */
export function canSanitize(): boolean {
  return Boolean(DOMPurify && DOMPurify.isSupported && typeof DOMPurify.sanitize === 'function');
}

/**
 * Sanitize an HTML fragment. Without a DOM (e.g. in Node tests) the input is
 * escaped instead, which is safe but shows markup as text.
 */
export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  if (!canSanitize()) return escapeHtml(html);
  return String(DOMPurify.sanitize(html, SANITIZE_CONFIG));
}
