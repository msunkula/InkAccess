/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditAccessibilityFacts, type AccessibilityFacts } from '../src/lib/accessibility.ts';

const facts = (over: Partial<AccessibilityFacts> = {}): AccessibilityFacts => ({
  headingTags: [],
  text: '',
  hasVisualDesc: false,
  hasPlaceholders: false,
  imageAlts: [],
  ...over,
});

test('clean page has no issues', () => {
  assert.deepEqual(auditAccessibilityFacts(facts({ headingTags: ['H4', 'H5', 'H4'], text: 'proof of \\( x \\)' })), []);
});

test('skipped heading levels are warnings (page content starts below h3)', () => {
  const issues = auditAccessibilityFacts(facts({ headingTags: ['H5', 'H4', 'H6'] }));
  assert.deepEqual(issues.map(i => i.message), [
    'Heading level skipped: H5 follows a level 3 context.',
    'Heading level skipped: H6 follows a level 4 context.',
  ]);
  assert.ok(issues.every(i => i.type === 'warning'));
});

test('diagram keywords need a visual description or placeholder', () => {
  assert.equal(auditAccessibilityFacts(facts({ text: 'see the graph below' })).length, 1);
  assert.deepEqual(auditAccessibilityFacts(facts({ text: 'see the graph below', hasVisualDesc: true })), []);
  assert.deepEqual(auditAccessibilityFacts(facts({ text: 'see the graph below', hasPlaceholders: true })), []);
});

test('images without alt are errors', () => {
  const issues = auditAccessibilityFacts(facts({ imageAlts: ['A plot', '', ''] }));
  assert.equal(issues.length, 2);
  assert.ok(issues.every(i => i.type === 'error' && i.message === 'Image found in content without alt text.'));
});

test('dollar-sign math without MathJax delimiters is an error', () => {
  const issues = auditAccessibilityFacts(facts({ text: 'let $x$ be real' }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].type, 'error');
  assert.deepEqual(auditAccessibilityFacts(facts({ text: 'costs $5 and \\( x \\)' })), []);
});
