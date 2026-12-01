/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countMathErrors, mathErrorMessages, sameCounts } from '../src/lib/mathErrors.ts';

test('countMathErrors counts formulas, not nodes', () => {
  assert.equal(countMathErrors(''), 0);
  assert.equal(countMathErrors('<p>No math</p>'), 0);
  const ok = '<mjx-container class="MathJax"><svg><g data-mml-node="mi"></g></svg></mjx-container>';
  // An error formula contains both the SVG merror node and the assistive MathML merror
  const bad = '<mjx-container class="MathJax"><svg><g data-mml-node="merror"></g></svg><mjx-assistive-mml><math><merror><mtext>x</mtext></merror></math></mjx-assistive-mml></mjx-container>';
  assert.equal(countMathErrors(ok + bad), 1);
  assert.equal(countMathErrors(bad + ok + bad), 2);
  assert.equal(countMathErrors('<mjx-container><mjx-merror></mjx-merror></mjx-container>'), 1);
});

test('mathErrorMessages builds one message per page with errors', () => {
  const msgs = mathErrorMessages({ 1: 0, 2: 1, 3: 4 });
  assert.deepEqual(Object.keys(msgs), ['2', '3']);
  assert.match(msgs[2][0], /^1 formula could not be rendered/);
  assert.match(msgs[3][0], /^4 formulas could not be rendered/);
});

test('sameCounts ignores zero entries', () => {
  assert.equal(sameCounts({ 1: 0 }, {}), true);
  assert.equal(sameCounts({ 1: 2 }, { 1: 2, 2: 0 }), true);
  assert.equal(sameCounts({ 1: 2 }, { 1: 3 }), false);
  assert.equal(sameCounts({ 1: 2 }, { 2: 2 }), false);
});
