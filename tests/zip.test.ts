/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip, crc32, dataUrlExtension, dataUrlToBytes, utf8 } from '../src/lib/zip.ts';

test('crc32 check value', () => {
  assert.equal(crc32(utf8('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('dataUrlToBytes and dataUrlExtension', () => {
  assert.deepEqual(Array.from(dataUrlToBytes('data:text/plain;base64,SGk=') ?? []), [72, 105]);
  assert.equal(dataUrlToBytes('data:text/plain,Hi'), null);
  assert.equal(dataUrlToBytes('not a url'), null);
  assert.equal(dataUrlExtension('data:image/jpeg;base64,xx'), 'jpg');
  assert.equal(dataUrlExtension('data:image/png;base64,xx'), 'png');
  assert.equal(dataUrlExtension('data:image/svg+xml;base64,xx'), 'svg');
  assert.equal(dataUrlExtension('data:image/webp;base64,xx'), 'webp');
  assert.equal(dataUrlExtension('garbage'), 'png');
});

test('buildZip writes valid stored entries', () => {
  const a = utf8('hello');
  const b = new Uint8Array([1, 2, 3, 4]);
  const zip = buildZip([{ name: 'doc.md', data: a }, { name: 'figures\\f1.png', data: b }]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

  // First local header
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(14, true), crc32(a));
  assert.equal(view.getUint32(18, true), 5);
  assert.equal(view.getUint16(26, true), 'doc.md'.length);
  assert.equal(new TextDecoder().decode(zip.subarray(30, 36)), 'doc.md');
  assert.equal(new TextDecoder().decode(zip.subarray(36, 41)), 'hello');

  // Second local header follows the first entry's data; backslashes become slashes
  const second = 30 + 6 + 5;
  assert.equal(view.getUint32(second, true), 0x04034b50);
  const nameLen = view.getUint16(second + 26, true);
  assert.equal(new TextDecoder().decode(zip.subarray(second + 30, second + 30 + nameLen)), 'figures/f1.png');

  // End of central directory
  const eocd = zip.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054b50);
  assert.equal(view.getUint16(eocd + 10, true), 2);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  assert.equal(cdOffset + cdSize, eocd);
  assert.equal(view.getUint32(cdOffset, true), 0x02014b50);
  assert.equal(view.getUint32(cdOffset + 42, true), 0); // first entry offset
});
