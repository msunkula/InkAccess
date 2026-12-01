/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageFingerprint } from '../src/lib/pipeline.ts';

test('imageFingerprint differs for images that share a long prefix', () => {
  const prefix = 'data:image/png;base64,' + 'A'.repeat(5000);
  assert.notEqual(imageFingerprint(prefix + 'xyz'), imageFingerprint(prefix + 'xyw'));
  assert.equal(imageFingerprint(prefix + 'xyz'), imageFingerprint(prefix + 'xyz'));
});
