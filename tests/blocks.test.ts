/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownBlocks, markdownToHtml } from '../src/lib/markdown.ts';
import {
  splitBlocks,
  joinBlocks,
  replaceBlock,
  splitBlockAt,
  mergeWithNext,
  blockKind,
  isInsideMath,
  insertAtCursor,
  insertSymbol,
  SYMBOL_GROUPS,
} from '../src/lib/blocks.ts';

const DOC = [
  '## 1. Limits',
  '',
  'Find \\(\\lim_{x \\to 0} \\frac{\\sin x}{x}\\).',
  'It equals one.',
  '',
  '- first item',
  '- second item with \\(x^2\\)',
  '  - nested',
  '',
  '\\[',
  '\\int_0^1 x\\,dx = \\tfrac12',
  '\\]',
  '',
  '> a quoted remark',
  '',
  '| a | b |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  'Before the figure',
  '[[FIGURE 0: a parabola]]',
  'after the figure.',
  '',
  '```',
  'code  block',
  '```',
  '',
  '### Sub heading',
].join('\n');

test('markdownBlocks: joined block HTML equals markdownToHtml (both figure modes)', () => {
  for (const figures of ['placeholder', 'describe'] as const) {
    const blocks = markdownBlocks(DOC, { figures });
    const joined = blocks.map((b) => b.html).filter((h) => h !== '').join('\n');
    assert.equal(joined, markdownToHtml(DOC, { figures }));
  }
});

test('markdownBlocks: indexes are sequential and sources come from the input', () => {
  const blocks = markdownBlocks(DOC);
  blocks.forEach((b, i) => assert.equal(b.index, i));
  assert.equal(blocks[0].source, '## 1. Limits');
  assert.ok(blocks.some((b) => b.source.startsWith('\\[') && b.source.endsWith('\\]')));
  assert.ok(blocks.some((b) => b.source.startsWith('| a | b |')));
  assert.ok(blocks.some((b) => b.source.startsWith('```')));
  // A figure marker mid-paragraph is its own block between the two halves
  const fig = blocks.findIndex((b) => /^\[\[FIGURE 0/.test(b.source));
  assert.ok(fig > 0);
  assert.equal(blocks[fig - 1].source, 'Before the figure');
  assert.equal(blocks[fig + 1].source, 'after the figure.');
  assert.match(blocks[fig].html, /diagram-placeholder/);
});

test('markdownBlocks: empty input gives no blocks', () => {
  assert.deepEqual(markdownBlocks(''), []);
  assert.deepEqual(splitBlocks(''), []);
});

test('splitBlocks / joinBlocks round trip renders the same HTML', () => {
  const again = joinBlocks(splitBlocks(DOC));
  assert.equal(markdownToHtml(again), markdownToHtml(DOC));
  // and is stable from then on
  assert.equal(joinBlocks(splitBlocks(again)), again);
});

test('joinBlocks drops empty blocks and normalizes line endings', () => {
  assert.equal(joinBlocks(['a\r\nb', '', '   ', 'c  \n\n']), 'a\nb\n\nc');
});

test('replaceBlock replaces, removes and appends', () => {
  const md = 'one\n\ntwo\n\nthree';
  assert.deepEqual(replaceBlock(md, 1, 'TWO'), { markdown: 'one\n\nTWO\n\nthree', index: 1 });
  assert.equal(replaceBlock(md, 1, '').markdown, 'one\n\nthree');
  assert.equal(replaceBlock(md, 9, 'four').markdown, 'one\n\ntwo\n\nthree\n\nfour');
  // A replacement that is itself two blocks
  const r = replaceBlock(md, 0, '## Title\n\nbody');
  assert.equal(r.markdown, '## Title\n\nbody\n\ntwo\n\nthree');
  assert.equal(r.index, 0);
});

test('splitBlockAt splits at the cursor and points at the second part', () => {
  const md = 'one\n\nalpha beta\n\nthree';
  const text = 'alpha beta';
  const r = splitBlockAt(md, 1, text, 5);
  assert.ok(r);
  assert.equal(r.markdown, 'one\n\nalpha\n\nbeta\n\nthree');
  assert.equal(r.index, 2);
  assert.equal(splitBlocks(r.markdown)[r.index], 'beta');
  // Nothing on one side: no split
  assert.equal(splitBlockAt(md, 1, text, 0), null);
  assert.equal(splitBlockAt(md, 1, text, text.length), null);
  assert.equal(splitBlockAt(md, 7, text, 3), null);
});

test('splitBlockAt uses the edited text, not the stored block', () => {
  const r = splitBlockAt('one\n\ntwo', 1, 'edited first\nedited second', 'edited first'.length);
  assert.ok(r);
  assert.equal(r.markdown, 'one\n\nedited first\n\nedited second');
});

test('mergeWithNext joins two paragraphs into one block', () => {
  const md = 'one\n\ntwo\n\nthree';
  const r = mergeWithNext(md, 0, 'one');
  assert.ok(r);
  assert.equal(r.markdown, 'one\ntwo\n\nthree');
  assert.equal(r.index, 0);
  assert.equal(splitBlocks(r.markdown).length, 2);
  assert.equal(mergeWithNext(md, 2, 'three'), null);
  assert.equal(mergeWithNext(md, -1, 'x'), null);
});

test('blockKind recognizes the block types', () => {
  assert.equal(blockKind('## Heading'), 'heading');
  assert.equal(blockKind('Some text'), 'paragraph');
  assert.equal(blockKind('- a\n- b'), 'list');
  assert.equal(blockKind('1. a'), 'list');
  assert.equal(blockKind('\\[\nx^2\n\\]'), 'equation');
  assert.equal(blockKind('$$x$$'), 'equation');
  assert.equal(blockKind('[[FIGURE 2: a graph]]'), 'figure');
  assert.equal(blockKind('| a | b |\n| --- | --- |'), 'table');
  assert.equal(blockKind('> quote'), 'quote');
  assert.equal(blockKind('```\ncode\n```'), 'code');
  assert.equal(blockKind('---'), 'rule');
});

test('isInsideMath tracks the math delimiters before the cursor', () => {
  const t = 'a \\(x + y\\) b \\[ z';
  assert.equal(isInsideMath(t, 1), false);
  assert.equal(isInsideMath(t, 5), true);
  assert.equal(isInsideMath(t, t.indexOf(' b')), false);
  assert.equal(isInsideMath(t, t.length), true);
  assert.equal(isInsideMath('$a$ and $b', 10), true);
  assert.equal(isInsideMath('$$x$$ y', 7), false);
  // \\ is a line break, not an escaped delimiter
  assert.equal(isInsideMath('\\[ a \\\\ b', 9), true);
});

test('insertAtCursor replaces the selection and places the caret', () => {
  assert.deepEqual(insertAtCursor('hello world', 6, 11, 'there'), { text: 'hello there', cursor: 11 });
  assert.deepEqual(insertAtCursor('ab', 1, 1, '{}', 1), { text: 'a{}b', cursor: 2 });
  assert.deepEqual(insertAtCursor('ab', 9, 9, 'c'), { text: 'abc', cursor: 3 });
});

test('insertSymbol wraps LaTeX in \\( \\) outside math only', () => {
  const frac = { latex: '\\frac{}{}', caret: 6 };
  const outside = insertSymbol('x = ', 4, 4, frac);
  assert.equal(outside.text, 'x = \\(\\frac{}{}\\)');
  assert.equal(outside.cursor, 4 + 2 + 6);
  assert.equal(outside.text.slice(outside.cursor, outside.cursor + 1), '}');

  const inside = insertSymbol('\\(a  \\)', 4, 4, { latex: '\\alpha' });
  assert.equal(inside.text, '\\(a \\alpha \\)');
  assert.equal(inside.cursor, 4 + '\\alpha'.length);
});

test('SYMBOL_GROUPS: every item has a name, LaTeX and an in-range caret', () => {
  assert.ok(SYMBOL_GROUPS.length >= 5);
  for (const g of SYMBOL_GROUPS) {
    assert.ok(g.items.length > 0, g.name);
    for (const item of g.items) {
      assert.ok(item.name && item.latex && item.label);
      if (item.caret !== undefined) assert.ok(item.caret >= 0 && item.caret <= item.latex.length, item.name);
    }
  }
});
