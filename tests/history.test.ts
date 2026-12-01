/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySnapshot, canRedo, canUndo, emptyHistory, historyKeyAction, pushHistory,
  redoHistory, snapshotOf, undoHistory, type PageSnapshot,
} from '../src/lib/history.ts';
import type { PageResult } from '../src/lib/types.ts';

const page = (markdown: string): PageResult => ({
  pageNumber: 1,
  imageBase64: 'data:image/png;base64,AAAA',
  markdown,
  htmlContent: `<p>${markdown}</p>`,
  accessibilityIssues: [],
  diagrams: [],
  status: 'ok',
} as PageResult);

const snap = (md: string): PageSnapshot => snapshotOf(page(md));

test('snapshotOf / applySnapshot round-trip keeps page identity', () => {
  const p = { ...page('new'), pageNumber: 7 } as PageResult;
  const restored = applySnapshot(p, snap('old'));
  assert.equal(restored.pageNumber, 7);
  assert.equal(restored.markdown, 'old');
  assert.equal(restored.htmlContent, '<p>old</p>');
});

test('push, undo and redo', () => {
  let h = emptyHistory();
  assert.equal(canUndo(h), false);
  h = pushHistory(h, snap('v1'));
  h = pushHistory(h, snap('v2'));
  assert.equal(h.past.length, 2);

  const u1 = undoHistory(h, snap('v3'));
  assert.ok(u1);
  assert.equal(u1.snapshot.markdown, 'v2');
  assert.equal(canRedo(u1.history), true);

  const u2 = undoHistory(u1.history, u1.snapshot);
  assert.equal(u2?.snapshot.markdown, 'v1');
  assert.equal(undoHistory(u2.history, u2.snapshot), null);

  const r1 = redoHistory(u2.history, u2.snapshot);
  assert.equal(r1?.snapshot.markdown, 'v2');
  const r2 = redoHistory(r1.history, r1.snapshot);
  assert.equal(r2?.snapshot.markdown, 'v3');
  assert.equal(redoHistory(r2.history, r2.snapshot), null);
  assert.equal(r2.history.past.length, 2);
});

test('a new edit clears the redo stack', () => {
  let h = pushHistory(undefined, snap('v1'));
  const u = undoHistory(h, snap('v2'));
  assert.ok(u && canRedo(u.history));
  h = pushHistory(u.history, snap('v1b'));
  assert.equal(canRedo(h), false);
});

test('consecutive identical snapshots are stored once', () => {
  let h = pushHistory(undefined, snap('same'));
  h = pushHistory(h, snap('same'));
  assert.equal(h.past.length, 1);
});

test('history is bounded', () => {
  let h = emptyHistory();
  for (let i = 0; i < 60; i++) h = pushHistory(h, snap(`v${i}`));
  assert.equal(h.past.length, 50);
  assert.equal(h.past[0].markdown, 'v10');
  let small = emptyHistory();
  for (let i = 0; i < 5; i++) small = pushHistory(small, snap(`v${i}`), 3);
  assert.deepEqual(small.past.map(s => s.markdown), ['v2', 'v3', 'v4']);
});

test('historyKeyAction', () => {
  assert.equal(historyKeyAction({ key: 'z', ctrlKey: true }), 'undo');
  assert.equal(historyKeyAction({ key: 'Z', ctrlKey: true, shiftKey: true }), 'redo');
  assert.equal(historyKeyAction({ key: 'y', ctrlKey: true }), 'redo');
  assert.equal(historyKeyAction({ key: 'z', metaKey: true }), 'undo');
  assert.equal(historyKeyAction({ key: 'z' }), null);
  assert.equal(historyKeyAction({ key: 'z', ctrlKey: true, altKey: true }), null);
  assert.equal(historyKeyAction({ key: 'x', ctrlKey: true }), null);
});
