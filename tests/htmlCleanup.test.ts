/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDurationSeconds, formatErrorMessage, safeJsonParse } from '../src/lib/htmlCleanup.ts';

test('safeJsonParse handles plain and fenced JSON', () => {
  assert.deepEqual(safeJsonParse('{"a":1}', null), { a: 1 });
  assert.deepEqual(safeJsonParse('```json\n[{"box_2d":[1,2,3,4]}]\n```', []), [{ box_2d: [1, 2, 3, 4] }]);
});

test('safeJsonParse extracts JSON embedded in prose', () => {
  assert.deepEqual(safeJsonParse('Here you go: {"refinedAlt":"x"} thanks', {}), { refinedAlt: 'x' });
  assert.deepEqual(safeJsonParse('Result: [1, 2] done', []), [1, 2]);
});

test('safeJsonParse falls back on empty or invalid input', () => {
  assert.deepEqual(safeJsonParse('not json', { ok: false }), { ok: false });
  assert.deepEqual(safeJsonParse('', []), []);
  assert.deepEqual(safeJsonParse(null, []), []);
  assert.deepEqual(safeJsonParse(undefined, 'x'), 'x');
});

test('formatDurationSeconds', () => {
  assert.equal(formatDurationSeconds(42), '42s');
  assert.equal(formatDurationSeconds(125), '2m 5s');
  assert.equal(formatDurationSeconds(3725), '1h 2m 5s');
  assert.equal(formatDurationSeconds(-3), '0s');
  assert.equal(formatDurationSeconds(1.2), '2s');
});

test('formatErrorMessage: cancellation', () => {
  const abort = new Error('The operation was aborted.');
  abort.name = 'AbortError';
  assert.equal(formatErrorMessage(abort, 'default'), 'Cancelled by user.');
});

test('formatErrorMessage: rate limit with retry hint', () => {
  const msg = formatErrorMessage({ status: 429, message: 'Too many requests', retryDelaySeconds: 42 }, 'default');
  assert.ok(msg.startsWith('Gemini API Rate Limit reached (429).'), msg);
  assert.ok(msg.includes('Please retry in 42s.'), msg);
});

test('formatErrorMessage: daily quota names the model', () => {
  const msg = formatErrorMessage({ status: 429, message: 'Quota exceeded per day for gemini-3.8-flash' }, 'default');
  assert.ok(msg.startsWith('Daily Quota Exceeded for Gemini 3.8 Flash'), msg);
});

test('formatErrorMessage: server overload', () => {
  assert.ok(formatErrorMessage({ status: 503, message: 'x' }, 'default').includes('high demand'));
  assert.ok(formatErrorMessage(new Error('Model is overloaded'), 'default').includes('high demand'));
});

test('formatErrorMessage: passes plain messages through, hides HTML bodies', () => {
  assert.equal(formatErrorMessage(new Error('Something specific'), 'default'), 'Something specific');
  assert.equal(formatErrorMessage(new Error('<!doctype html><html>oops</html>'), 'default'), 'default');
  assert.equal(formatErrorMessage(null, 'default'), 'default');
});
