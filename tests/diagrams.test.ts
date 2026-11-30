/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDiagramIndex,
  reconcilePlaceholders,
  renderDiagramHtml,
  replaceDiagramPlaceholders,
  safeImageSrc,
  splitByPlaceholders,
} from '../src/lib/diagrams.ts';

const sel = (ymin: number, alt?: string) => ({ bounds: { ymin }, alt });

test('parseDiagramIndex accepts only diag-N ids', () => {
  assert.equal(parseDiagramIndex('diag-0'), 0);
  assert.equal(parseDiagramIndex(' DIAG-12 '), 12);
  assert.equal(parseDiagramIndex('diag-x'), -1);
  assert.equal(parseDiagramIndex('mydiag-1'), -1);
  assert.equal(parseDiagramIndex('diag-1-extra'), -1);
  assert.equal(parseDiagramIndex(null), -1);
});

test('all placeholders present: everything kept, nothing inserted', () => {
  const r = reconcilePlaceholders(
    [{ id: 'diag-0', blockIndex: 1 }, { id: 'diag-1', blockIndex: 4 }],
    [sel(100), sel(600)],
    6,
  );
  assert.deepEqual(r.decisions, [
    { action: 'keep', selectionIndex: 0 },
    { action: 'keep', selectionIndex: 1 },
  ]);
  assert.deepEqual(r.inserts, []);
});

test('unknown ids and duplicates are removed (first occurrence wins)', () => {
  const r = reconcilePlaceholders(
    [
      { id: 'diag-1', blockIndex: 2 },
      { id: 'diag-7', blockIndex: 3 },
      { id: 'figure', blockIndex: 3 },
      { id: 'diag-1', blockIndex: 5 },
      { id: 'diag-0', blockIndex: 0 },
    ],
    [sel(50), sel(500)],
    8,
  );
  assert.deepEqual(r.decisions, [
    { action: 'keep', selectionIndex: 1 },
    { action: 'remove', reason: 'unknown-id' },
    { action: 'remove', reason: 'unknown-id' },
    { action: 'remove', reason: 'duplicate' },
    { action: 'keep', selectionIndex: 0 },
  ]);
  assert.deepEqual(r.inserts, []);
});

test('missing selection is placed after the anchor above it', () => {
  // diag-0 at y=100 in block 1, diag-2 at y=800 in block 6; diag-1 (y=450) was skipped.
  const r = reconcilePlaceholders(
    [{ id: 'diag-0', blockIndex: 1 }, { id: 'diag-2', blockIndex: 6 }],
    [sel(100), sel(450), sel(800)],
    9,
  );
  assert.deepEqual(r.inserts, [{ selectionIndex: 1, beforeBlock: 2 }]);
});

test('missing selection above every anchor goes before the first anchor', () => {
  const r = reconcilePlaceholders([{ id: 'diag-1', blockIndex: 3 }], [sel(20), sel(500)], 5);
  assert.deepEqual(r.inserts, [{ selectionIndex: 0, beforeBlock: 3 }]);
});

test('missing selection below every anchor goes after the last anchor', () => {
  const r = reconcilePlaceholders([{ id: 'diag-0', blockIndex: 4 }], [sel(20), sel(900)], 5);
  assert.deepEqual(r.inserts, [{ selectionIndex: 1, beforeBlock: 5 }]);
});

test('with no anchors, missing selections are appended in page order', () => {
  const r = reconcilePlaceholders([{ id: 'bogus', blockIndex: 0 }], [sel(700), sel(100), sel(400)], 3);
  assert.deepEqual(r.decisions, [{ action: 'remove', reason: 'unknown-id' }]);
  assert.deepEqual(r.inserts, [
    { selectionIndex: 1, beforeBlock: 3 },
    { selectionIndex: 2, beforeBlock: 3 },
    { selectionIndex: 0, beforeBlock: 3 },
  ]);
});

test('several missing selections at the same spot keep vertical order', () => {
  const r = reconcilePlaceholders([{ id: 'diag-0', blockIndex: 0 }], [sel(10), sel(900), sel(300)], 2);
  assert.deepEqual(r.inserts, [
    { selectionIndex: 2, beforeBlock: 1 },
    { selectionIndex: 1, beforeBlock: 1 },
  ]);
});

test('renderDiagramHtml escapes alt text everywhere and rejects non-image sources', () => {
  const html = renderDiagramHtml({
    id: 'd1',
    editedBase64: 'data:image/png;base64,AAAA',
    alt: '<script>alert(1)</script> "quoted" & more',
    width: 999,
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('alt="&lt;script&gt;alert(1)&lt;/script&gt; &quot;quoted&quot; &amp; more"'));
  assert.ok(html.includes('<span>&lt;script&gt;'));
  assert.ok(html.includes('width: 300%'), 'width is clamped to the editor maximum');
  assert.equal(safeImageSrc('javascript:alert(1)'), '');
  assert.equal(safeImageSrc('data:image/svg+xml;base64,PHN2Zz4='), '');
  const styled = renderDiagramHtml({ id: 'd', editedBase64: 'x', alt: 'a<b', width: 50 }, { selfStyled: true });
  assert.ok(styled.includes('src=""'));
  assert.ok(styled.includes('a&lt;b'));
});

test('replaceDiagramPlaceholders uses a function replacer (no $& expansion)', () => {
  const html = '<p>Intro</p><diagram-placeholder id="diag-abc" alt="x"></diagram-placeholder><p>After</p>' +
    '<diagram-placeholder id="diag-unknown"></diagram-placeholder>';
  const out = replaceDiagramPlaceholders(html, [{ id: 'diag-abc', label: 'costs $& and $1' }], (d) => `<figure>${d.label}</figure>`);
  assert.equal(
    out,
    '<p>Intro</p><figure>costs $& and $1</figure><p>After</p><diagram-placeholder id="diag-unknown"></diagram-placeholder>',
  );
});

test('splitByPlaceholders yields html and diagram parts in order', () => {
  const parts = splitByPlaceholders('<p>a</p><diagram-placeholder id="d1">desc</diagram-placeholder><p>b</p><diagram-placeholder id=\'d2\'></diagram-placeholder>');
  assert.deepEqual(parts, [
    { type: 'html', html: '<p>a</p>' },
    { type: 'diagram', id: 'd1' },
    { type: 'html', html: '<p>b</p>' },
    { type: 'diagram', id: 'd2' },
  ]);
});
