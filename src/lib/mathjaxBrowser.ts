/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * In-app MathJax typesetting from the bundled `mathjax-full` package (no CDN).
 * All typeset requests run through one serial queue, because concurrent renders
 * on a shared MathJax document interfere with each other. A small
 * `window.MathJax` shim (typesetPromise / typesetClear) is installed so existing
 * callers keep working unchanged.
 */

import { browserAdaptor } from 'mathjax-full/js/adaptors/browserAdaptor.js';
import { createHandler, createTexInput, createSvgOutput, MATH_SUPPORT_CSS } from './mathjaxSetup.ts';
import { createSerialQueue } from './typesetQueue.ts';

// MathJax document generics vary by adaptor; keep them loose here
let mathDocument: any = null;
const queue = createSerialQueue();

const ensureDocument = () => {
  if (mathDocument || typeof document === 'undefined') return mathDocument;
  const adaptor = browserAdaptor();
  const handler = createHandler(adaptor);
  mathDocument = handler.create(document, {
    InputJax: createTexInput(),
    OutputJax: createSvgOutput(),
  });
  if (!document.getElementById('inkaccess-math-support')) {
    const style = document.createElement('style');
    style.id = 'inkaccess-math-support';
    style.textContent = MATH_SUPPORT_CSS;
    document.head.appendChild(style);
  }
  return mathDocument;
};

/**
 * Typesets math inside the given elements (or the whole document), queued after
 * any typeset already in progress. Elements no longer attached are skipped.
 */
export const typesetMath = (elements?: Element[] | null): Promise<void> =>
  queue.enqueue(() => {
    const doc = ensureDocument();
    if (!doc) return;
    const targets = elements ? elements.filter(el => el && el.isConnected) : null;
    if (targets && targets.length === 0) return;
    // Forget math items from earlier renders (React may have replaced their nodes)
    doc.clear();
    doc.options.elements = targets;
    doc.reset();
    doc.render();
  });

/** Installs the `window.MathJax` shim backed by the bundled typesetter. Idempotent. */
export const installMathJax = (): void => {
  if (typeof window === 'undefined') return;
  const w = window as any;
  if (w.MathJax && w.MathJax.__inkaccess) return;
  w.MathJax = {
    __inkaccess: true,
    version: '3-bundled',
    typesetPromise: (elements?: Element[]) => typesetMath(elements ?? null),
    typesetClear: () => {
      queue.enqueue(() => { mathDocument?.clear(); });
    },
  };
};
