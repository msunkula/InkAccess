/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure helpers for MathJax error reporting. After typesetting, each formula that
 * TeX could not parse contains an `merror` node; we count formulas (not nodes, so
 * the hidden assistive MathML copy is not counted twice) and turn the counts into
 * review-queue messages.
 */

const ERROR_RE = /data-mml-node="merror"|<mjx-merror\b|<merror\b/i;

/** Number of typeset formulas (mjx-container) in an HTML string that contain an error. */
export const countMathErrors = (html: string): number => {
  if (!html) return 0;
  const parts = html.split(/<mjx-container\b/i);
  let count = 0;
  for (let i = 1; i < parts.length; i++) {
    if (ERROR_RE.test(parts[i])) count++;
  }
  return count;
};

/** One review message per page with at least one broken formula. */
export const mathErrorMessages = (counts: Record<number, number>): Record<number, string[]> => {
  const out: Record<number, string[]> = {};
  for (const key of Object.keys(counts)) {
    const page = Number(key);
    const n = counts[page];
    if (!n || n <= 0) continue;
    out[page] = [
      n === 1
        ? '1 formula could not be rendered (LaTeX error). Check it in Edit.'
        : `${n} formulas could not be rendered (LaTeX errors). Check them in Edit.`,
    ];
  }
  return out;
};

/** Shallow equality for count maps, so state is only updated when something changed. */
export const sameCounts = (a: Record<number, number>, b: Record<number, number>): boolean => {
  const ka = Object.keys(a).filter(k => a[Number(k)] > 0);
  const kb = Object.keys(b).filter(k => b[Number(k)] > 0);
  if (ka.length !== kb.length) return false;
  return ka.every(k => a[Number(k)] === b[Number(k)]);
};
