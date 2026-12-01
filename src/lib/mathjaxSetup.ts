/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Shared MathJax 3 setup (bundled from the `mathjax-full` package, no CDN).
 * TeX input with the \( \) / \[ \] delimiters our Markdown renderer emits, SVG output
 * (self-contained, needs no web fonts) and assistive MathML for screen readers.
 * Handlers are created per adaptor and never registered globally, so the browser
 * typesetter and the export pre-renderer can coexist.
 */

import { HTMLHandler } from 'mathjax-full/js/handlers/html/HTMLHandler.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { AssistiveMmlHandler } from 'mathjax-full/js/a11y/assistive-mml.js';

/**
 * Packages that need the dynamic MathJax loader (require / autoload), would hide
 * errors from our error counter (noerrors / noundefined), or are irrelevant here.
 */
const EXCLUDED_PACKAGES = new Set(['require', 'autoload', 'noerrors', 'noundefined', 'bussproofs', 'setoptions']);

export const texPackages = (): string[] =>
  (AllPackages as string[]).filter(p => !EXCLUDED_PACKAGES.has(p));

export const createTexInput = () =>
  new TeX({
    packages: texPackages(),
    // Same delimiters as the previous CDN configuration; the Markdown renderer
    // already normalizes $ / $$ to these, and bare $ would clash with prices
    inlineMath: [['\\(', '\\)']],
    displayMath: [['\\[', '\\]']],
  });

/** SVG output; fontCache 'local' keeps every formula self-contained (safe to copy / export). */
export const createSvgOutput = () => new SVG({ fontCache: 'local' });

/** An HTML handler for the given adaptor with assistive MathML enabled. */
export const createHandler = (adaptor: any) => {
  const handler = new HTMLHandler(adaptor);
  AssistiveMmlHandler(handler);
  return handler;
};

/**
 * Extra CSS for pages that contain pre-rendered (or app-rendered) SVG math: the
 * assistive MathML copy is visually hidden but still read by screen readers, and
 * display math is centred on its own line.
 */
export const MATH_SUPPORT_CSS = `
mjx-container[jax="SVG"] { direction: ltr; }
mjx-container[jax="SVG"] > svg { overflow: visible; min-height: 1px; min-width: 1px; }
mjx-container[jax="SVG"][display="true"] { display: block; text-align: center; margin: 1em 0; overflow-x: auto; overflow-y: hidden; }
mjx-assistive-mml { position: absolute !important; top: 0; left: 0; clip: rect(1px, 1px, 1px, 1px); padding: 1px 0 0 0 !important; border: 0 !important; display: block !important; width: auto !important; overflow: hidden !important; user-select: none; }
mjx-assistive-mml[display="block"] { width: 100% !important; }
mjx-container { position: relative; }
`.trim();
