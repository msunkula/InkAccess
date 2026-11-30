/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSanitize, sanitizeHtml } from '../src/lib/sanitize.ts';

test('sanitizeHtml falls back to escaping when no DOM is available', { skip: canSanitize() }, () => {
  assert.equal(sanitizeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(sanitizeHtml(''), '');
  assert.equal(sanitizeHtml(null), '');
});

test('sanitizeHtml strips scripts but keeps placeholders and math (needs a DOM)', { skip: !canSanitize() }, () => {
  const out = sanitizeHtml(
    '<p onclick="x()">\\( a^2 \\)</p><script>alert(1)</script>' +
      '<diagram-placeholder id="diag-0" alt="graph" ymin="1" xmin="2" ymax="3" xmax="4"></diagram-placeholder>' +
      '<img src="data:image/png;base64,AAAA" alt="d">',
  );
  assert.ok(!out.includes('<script'));
  assert.ok(!out.includes('onclick'));
  assert.ok(out.includes('\\( a^2 \\)'));
  assert.ok(out.includes('<diagram-placeholder id="diag-0"'));
  assert.ok(out.includes('src="data:image/png;base64,AAAA"'));
});
