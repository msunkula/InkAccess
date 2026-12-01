/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mathToSpeech,
  plainTitle,
  polishAlt,
  firstSentence,
  altHasMath,
  altTextIssue,
  ALT_TARGET_LENGTH,
} from '../src/lib/altText.ts';

test('mathToSpeech: fractions, powers and subscripts', () => {
  assert.equal(mathToSpeech('\\frac{a}{b}'), 'a over b');
  assert.equal(mathToSpeech('\\dfrac{1}{2}'), '1 over 2');
  assert.equal(mathToSpeech('x^2'), 'x squared');
  assert.equal(mathToSpeech('x^3'), 'x cubed');
  assert.equal(mathToSpeech('x^n'), 'x to the power n');
  assert.equal(mathToSpeech('x^{10}'), 'x to the power 10');
  assert.equal(mathToSpeech('x^{-1}'), 'x to the power negative 1');
  assert.equal(mathToSpeech('a_i'), 'a sub i');
  assert.equal(mathToSpeech('a_{n+1}'), 'a sub n plus 1');
});

test('mathToSpeech: Greek letters, relations and sets', () => {
  assert.equal(mathToSpeech('\\alpha + \\Omega'), 'alpha plus capital omega');
  assert.equal(mathToSpeech('x \\le y'), 'x is less than or equal to y');
  assert.equal(mathToSpeech('x \\geq y'), 'x is greater than or equal to y');
  assert.equal(mathToSpeech('a \\ne b'), 'a is not equal to b');
  assert.equal(mathToSpeech('x \\in \\mathbb{R}'), 'x in the real numbers');
  assert.equal(mathToSpeech('n \\in \\mathbb{N}'), 'n in the natural numbers');
  assert.equal(mathToSpeech('f: A \\to B'), 'f: A to B');
  assert.equal(mathToSpeech('x = \\infty'), 'x equals infinity');
});

test('mathToSpeech: integrals, sums, limits and roots', () => {
  assert.equal(mathToSpeech('\\int_0^1 f(x)\\,dx'), 'the integral from 0 to 1 of f(x) dx');
  assert.equal(mathToSpeech('\\int f'), 'the integral f');
  assert.equal(mathToSpeech('\\sum_{i=1}^{n} i'), 'the sum from i equals 1 to n of i');
  assert.equal(mathToSpeech('\\lim_{x \\to \\infty} f(x)'), 'the limit as x approaches infinity of f(x)');
  assert.equal(mathToSpeech('\\sqrt{x}'), 'the square root of x');
  assert.equal(mathToSpeech('\\sqrt[3]{8}'), 'the cube root of 8');
  assert.equal(mathToSpeech('\\sqrt[5]{y}'), 'the 5th root of y');
});

test('mathToSpeech: absolute values, accents, styles and unknown commands', () => {
  assert.equal(mathToSpeech('|x|'), 'the absolute value of x');
  assert.equal(mathToSpeech('\\left| x \\right|'), 'the absolute value of x');
  assert.equal(mathToSpeech('\\bar{x}'), 'x bar');
  assert.equal(mathToSpeech('\\vec{v}'), 'vector v');
  assert.equal(mathToSpeech('\\mathbf{v} + \\text{const}'), 'v plus const');
  assert.equal(mathToSpeech('\\foo{x}'), 'foo x');
  assert.equal(mathToSpeech('\\sin x'), 'sine x');
  assert.equal(mathToSpeech('-x'), 'negative x');
  assert.equal(mathToSpeech('  a   +   b  '), 'a plus b');
  assert.equal(mathToSpeech('\\left( a \\right)'), '(a)');
  assert.equal(mathToSpeech(''), '');
});

test('mathToSpeech never leaves backslashes or braces behind', () => {
  const samples = ['\\frac{\\partial f}{\\partial x}', '\\binom{n}{k}', '\\{ x \\mid x > 0 \\}', 'e^{i\\pi} + 1 = 0', '\\frac{1}{'];
  for (const s of samples) {
    const spoken = mathToSpeech(s);
    assert.ok(!/[\\{}]/.test(spoken), `${s} -> ${spoken}`);
    assert.ok(spoken.length > 0);
  }
});

test('plainTitle replaces each math span with words', () => {
  assert.equal(plainTitle('Graph of \\(y = x^2\\)'), 'Graph of y equals x squared');
  assert.equal(plainTitle('Area $\\pi r^2$ of a disk'), 'Area pi r squared of a disk');
  assert.equal(plainTitle('Region \\[0 \\le x \\le 1\\]'), 'Region 0 is less than or equal to x is less than or equal to 1');
  assert.equal(plainTitle('**Bold** title'), 'Bold title');
  assert.equal(plainTitle('Plain title'), 'Plain title');
  assert.equal(plainTitle(''), '');
});

test('polishAlt trims, capitalizes, ends with a period and caps length at a word boundary', () => {
  assert.equal(polishAlt('  a parabola   opening upward '), 'A parabola opening upward.');
  assert.equal(polishAlt('Done!'), 'Done!');
  assert.equal(polishAlt('"quoted alt"'), 'Quoted alt.');
  assert.equal(polishAlt('ends with comma,'), 'Ends with comma.');
  assert.equal(polishAlt(''), '');
  const long = polishAlt('word '.repeat(60));
  assert.ok(long.length <= ALT_TARGET_LENGTH, `length ${long.length}`);
  assert.match(long, /^Word( word)+\.$/);
  assert.equal(polishAlt('abcdef ghijkl', 10).length <= 10, true);
});

test('firstSentence returns the first sentence only', () => {
  assert.equal(firstSentence('A parabola. It opens up.'), 'A parabola.');
  assert.equal(firstSentence('No period here'), 'No period here');
});

test('altHasMath and altTextIssue flag poor alt text', () => {
  assert.equal(altHasMath('Graph of \\(x^2\\)'), true);
  assert.equal(altHasMath('Graph of x squared'), false);
  assert.match(altTextIssue('Graph of \\(x^2\\)') ?? '', /LaTeX/);
  assert.match(altTextIssue('Arrow pointing to the text beside the graph') ?? '', /around the figure/);
  assert.match(altTextIssue('Note saying "this is a very long quotation that keeps going on and on for many words"') ?? '', /quotes/);
  assert.match(altTextIssue('A '.repeat(100)) ?? '', /long/);
  assert.equal(altTextIssue('A parabola opening upward.'), null);
  assert.equal(altTextIssue(''), null);
});
