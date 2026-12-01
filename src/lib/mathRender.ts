/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Export-time math pre-rendering: typesets every \( \) / \[ \] formula in an HTML
 * fragment to inline SVG (plus hidden assistive MathML) using MathJax's DOM-free
 * "lite" adaptor, so an exported file shows math without loading any script.
 * Works in the browser and in Node (tests). Import lazily: MathJax is large.
 */

import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { createHandler, createTexInput, createSvgOutput, MATH_SUPPORT_CSS } from './mathjaxSetup.ts';
import { countMathErrors } from './mathErrors.ts';

export interface PrerenderResult {
  /** The fragment with math replaced by SVG. */
  html: string;
  /** CSS required by the SVG output (include once per document). */
  css: string;
  /** Number of formulas that failed to parse. */
  errors: number;
}

let cached: { adaptor: ReturnType<typeof liteAdaptor>; handler: ReturnType<typeof createHandler> } | null = null;

const getHandler = () => {
  if (!cached) {
    const adaptor = liteAdaptor();
    cached = { adaptor, handler: createHandler(adaptor) };
  }
  return cached;
};

/** Typesets all math in an HTML body fragment to SVG. Text without math is returned unchanged. */
export const renderMathInFragment = (fragment: string): PrerenderResult => {
  if (!/\\\(|\\\[/.test(fragment)) {
    return { html: fragment, css: MATH_SUPPORT_CSS, errors: 0 };
  }
  const { adaptor, handler } = getHandler();
  // MathJax's generic node types don't line up across adaptor/output; keep them loose
  const svg: any = createSvgOutput();
  const doc: any = handler.create(`<!DOCTYPE html><html><head></head><body>${fragment}</body></html>`, {
    InputJax: createTexInput(),
    OutputJax: svg,
  });
  doc.render();
  const html = adaptor.innerHTML(adaptor.body(doc.document));
  const sheet = svg.styleSheet(doc);
  const css = `${sheet ? adaptor.textContent(sheet) : ''}\n${MATH_SUPPORT_CSS}`;
  return { html, css, errors: countMathErrors(html) };
};
