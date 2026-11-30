/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampNumber, escapeAttr, escapeHtml } from '../src/lib/html.ts';

test('escapeHtml encodes the five significant characters', () => {
  assert.equal(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
});

test('escapeHtml leaves MathJax delimiters and plain text alone', () => {
  assert.equal(escapeHtml('\\( x^2 \\) and \\[ y \\]'), '\\( x^2 \\) and \\[ y \\]');
  assert.equal(escapeHtml(''), '');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');
});

test('escapeHtml does not double-decode existing entities', () => {
  assert.equal(escapeHtml('&amp;'), '&amp;amp;');
});

test('escapeAttr also encodes newlines and tabs', () => {
  assert.equal(escapeAttr('line 1\nline "2"\tend'), 'line 1&#10;line &quot;2&quot;&#9;end');
  assert.equal(escapeAttr('a\r\nb'), 'a&#10;b');
});

test('clampNumber clamps and falls back on garbage', () => {
  assert.equal(clampNumber(150, 0, 100, 50), 100);
  assert.equal(clampNumber(-5, 0, 100, 50), 0);
  assert.equal(clampNumber('42', 0, 100, 50), 42);
  assert.equal(clampNumber('abc', 0, 100, 50), 50);
  assert.equal(clampNumber(NaN, 0, 100, 50), 50);
});
