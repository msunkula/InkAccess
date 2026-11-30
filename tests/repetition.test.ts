/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectRepetition, isLooping, trimRepetition } from '../src/lib/repetition.ts';

const healthyHtml = [
  '<h4>1. Limits</h4>',
  '<p>We say \\( \\lim_{x \\to a} f(x) = L \\) if for every \\( \\epsilon > 0 \\) there is a \\( \\delta > 0 \\).</p>',
  '<h4>2. Continuity</h4>',
  '<p>A function is continuous at \\( a \\) when the limit equals the value.</p>',
  '<ul><li>Polynomials are continuous.</li><li>Rational functions are continuous where defined.</li></ul>',
  '<table><tr><th>x</th><th>f(x)</th></tr><tr><td>0</td><td>1</td></tr><tr><td>1</td><td>2</td></tr></table>',
].join('\n');

test('healthy notes are not flagged', () => {
  assert.equal(isLooping(healthyHtml), false);
  assert.equal(trimRepetition(healthyHtml), healthyHtml);
  assert.equal(isLooping(''), false);
});

test('a short phrase repeated many times is detected and trimmed', () => {
  const prefix = '<p>The derivative of x^2 is 2x. ';
  const text = prefix + 'and so on '.repeat(120);
  const match = detectRepetition(text);
  assert.ok(match, 'expected a match');
  assert.equal(match.kind, 'chars');
  assert.equal(match.unitLength, 'and so on '.length);
  const trimmed = trimRepetition(text);
  assert.ok(trimmed.length < prefix.length + 30, `trimmed too little: ${trimmed.length}`);
  assert.ok(trimmed.startsWith(prefix.trimEnd()));
  assert.ok(trimmed.includes('and so on'));
});

test('a long repeated table row is detected even mid-row', () => {
  const row = '<tr><td>\\( x_n \\)</td><td>\\( \\frac{1}{n} \\)</td><td>converges to zero</td></tr>';
  const text = healthyHtml + '\n<table>' + row.repeat(12) + row.slice(0, 17);
  const match = detectRepetition(text);
  assert.ok(match);
  assert.equal(match.unitLength, row.length);
  const trimmed = trimRepetition(text);
  assert.ok(trimmed.startsWith(healthyHtml));
  assert.ok(trimmed.length <= healthyHtml.length + '\n<table>'.length + row.length);
});

test('repeated blocks of lines with whitespace noise are detected by the line scan', () => {
  const block = (pad: string) => `${pad}<p>Step: apply the ratio test.</p>\n${pad}<p>Then the series converges absolutely.</p>\n`;
  let text = healthyHtml + '\n';
  for (let i = 0; i < 7; i++) text += block(i % 2 ? '  ' : '    ');
  const match = detectRepetition(text);
  assert.ok(match);
  assert.equal(match.kind, 'lines');
  const trimmed = trimRepetition(text);
  assert.equal((trimmed.match(/ratio test/g) || []).length, 1);
  assert.ok(trimmed.startsWith(healthyHtml));
});

test('a handful of legitimate repeats is not enough to trigger', () => {
  const text = healthyHtml + '\n' + '<p>Repeat after me.</p>\n'.repeat(3);
  assert.equal(isLooping(text), false);
});

test('long runs of whitespace are ignored', () => {
  assert.equal(isLooping('<p>x</p>' + ' '.repeat(2000) + '<p>y</p>'), false);
  assert.equal(isLooping('<p>x</p>' + ' '.repeat(2000)), false);
});
