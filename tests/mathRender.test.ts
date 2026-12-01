/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// mathjax-full is large; skip gracefully if it is not installed
let mod: typeof import('../src/lib/mathRender.ts') | null = null;
try {
  mod = await import('../src/lib/mathRender.ts');
} catch {
  mod = null;
}

test('fragments without math are returned unchanged', (t) => {
  if (!mod) { t.skip('mathjax-full not available'); return; }
  const r = mod.renderMathInFragment('<p>No math here</p>');
  assert.equal(r.html, '<p>No math here</p>');
  assert.equal(r.errors, 0);
});

test('inline and display math become SVG with assistive MathML', (t) => {
  if (!mod) { t.skip('mathjax-full not available'); return; }
  const r = mod.renderMathInFragment('<p>Area \\(x^2\\) and</p><p>\\[\\frac{a}{b}\\]</p>');
  assert.equal(r.errors, 0);
  assert.equal(r.html.split('<mjx-container').length - 1, 2);
  assert.ok(r.html.includes('<svg'));
  assert.ok(r.html.includes('<mjx-assistive-mml'));
  assert.ok(!r.html.includes('\\('));
  assert.ok(r.css.length > 0);
});

test('broken LaTeX is counted as an error', (t) => {
  if (!mod) { t.skip('mathjax-full not available'); return; }
  // Delimiters are found, but \frac is missing its second argument
  const r = mod.renderMathInFragment('<p>\\(\\frac{1}\\)</p><p>\\(y\\)</p>');
  assert.equal(r.errors, 1);
});
