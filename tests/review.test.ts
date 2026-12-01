/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectReviewItems,
  groupByPage,
  illegibleMarkers,
  reviewTargetId,
  stepIndex,
  canMoveAltToNotes,
  shortenedAlt,
  insertNoteAfterFigure,
  type ReviewablePage,
} from '../src/lib/review.ts';

const longQuote = 'Arrow with the note "the derivative of the position function gives the velocity at every single instant of time"';

const pages: ReviewablePage[] = [
  {
    pageNumber: 2,
    status: 'ok',
    markdown: 'Text [[illegible]] and [[illegible: limit]].\n\n[[FIGURE 0: graph]]',
    diagrams: [
      { id: 'diag-0', alt: 'Graph of \\(x^2\\)' },
      { id: 'diag-1', alt: '', needsReview: true },
      { id: 'diag-2', alt: 'A clean alt.', autoDetected: true, needsReview: true },
      { id: 'diag-3', alt: longQuote },
    ],
    accessibilityIssues: [
      { type: 'warning', message: 'Heading level skipped: H6 follows a level 4 context.' },
      { type: 'error', message: 'Image found in content without alt text.' },
    ],
  },
  { pageNumber: 1, status: 'error', error: 'Quota exceeded' },
  { pageNumber: 3, status: 'interrupted' },
  { pageNumber: 4, status: 'ok', markdown: 'All good.', diagrams: [{ id: 'diag-0', alt: 'Unit circle.' }], accessibilityIssues: [] },
];

test('collectReviewItems gathers every kind of problem in page order', () => {
  const items = collectReviewItems(pages, { 4: ['Undefined control sequence \\frc'] });
  assert.deepEqual(items.map((i) => [i.page, i.kind, i.target ?? null]), [
    [1, 'page-error', null],
    [2, 'alt-quality', 'diag-0'],
    [2, 'alt-missing', 'diag-1'],
    [2, 'figure-review', 'diag-1'],
    [2, 'figure-review', 'diag-2'],
    [2, 'alt-quality', 'diag-3'],
    [2, 'illegible', null],
    [2, 'illegible', null],
    [2, 'heading-skip', null],
    [2, 'accessibility', null],
    [3, 'page-error', null],
    [4, 'math-error', null],
  ]);
  assert.equal(items[0].message, 'Quota exceeded');
  assert.match(items[1].message, /^Figure 1: .*LaTeX/);
  assert.match(items[4].message, /found automatically/);
  assert.match(items[7].message, /best guess: "limit"/);
  assert.match(items[10].message, /interrupted/);
});

test('collectReviewItems is empty for a clean document', () => {
  assert.deepEqual(collectReviewItems([pages[3]]), []);
});

test('illegibleMarkers returns guesses', () => {
  assert.deepEqual(illegibleMarkers('a [[illegible]] b [[ illegible :  x  y ]] c [[ILLEGIBLE: [z]]]'), ['', 'x y', '[z]']);
  assert.deepEqual(illegibleMarkers(''), []);
});

test('groupByPage, reviewTargetId and stepIndex', () => {
  const groups = groupByPage(collectReviewItems(pages));
  assert.deepEqual(groups.map((g) => [g.page, g.items.length]), [[1, 1], [2, 9], [3, 1]]);
  assert.equal(reviewTargetId({ page: 2, target: 'diag-1' }), 'diagram-2-diag-1');
  assert.equal(reviewTargetId({ page: 3 }), 'page-card-3');
  assert.equal(stepIndex(-1, 3, 1), 0);
  assert.equal(stepIndex(-1, 3, -1), 2);
  assert.equal(stepIndex(2, 3, 1), 0);
  assert.equal(stepIndex(0, 3, -1), 2);
  assert.equal(stepIndex(0, 0, 1), -1);
});

test('Move to notes: availability, shortened alt and note insertion', () => {
  assert.equal(canMoveAltToNotes(longQuote), true);
  assert.equal(canMoveAltToNotes('Graph of \\(x^2\\)'), false);
  assert.equal(canMoveAltToNotes('Fine.'), false);
  assert.equal(shortenedAlt({ alt: longQuote, title: 'Velocity from \\(s(t)\\)' }), 'Velocity from s(t).');
  assert.equal(shortenedAlt({ alt: 'A long first sentence. Then more.', title: '' }), 'A long first sentence.');

  const md = 'Intro.\n\n[[FIGURE 0: a]]\n\nMiddle.\n\n[[FIGURE 1: b [0, 1]]]\n\nEnd.';
  assert.equal(insertNoteAfterFigure(md, 1, '  The note  text. '), 'Intro.\n\n[[FIGURE 0: a]]\n\nMiddle.\n\n[[FIGURE 1: b [0, 1]]]\n\nThe note text.\n\nEnd.');
  assert.equal(insertNoteAfterFigure('Only text.', 4, 'Note.'), 'Only text.\n\nNote.');
  assert.equal(insertNoteAfterFigure(md, 0, '   '), md);
});
