/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, naturalCompare, planUpload, uploadDisplayName } from '../src/lib/inputFiles.ts';

const f = (name: string, type = '') => ({ name, type });

test('classifyFile uses MIME type, then extension', () => {
  assert.equal(classifyFile(f('a.pdf', 'application/pdf')), 'pdf');
  assert.equal(classifyFile(f('A.PDF')), 'pdf');
  assert.equal(classifyFile(f('a.png', 'image/png')), 'image');
  assert.equal(classifyFile(f('a.jpg', 'image/jpeg')), 'image');
  assert.equal(classifyFile(f('scan.webp')), 'image');
  assert.equal(classifyFile(f('scan.bmp', 'application/octet-stream')), 'image');
  assert.equal(classifyFile(f('a.gif', 'image/gif')), 'image');
  assert.equal(classifyFile(f('a.svg', 'image/svg+xml')), null);
  assert.equal(classifyFile(f('notes.docx', 'application/msword')), null);
});

test('naturalCompare orders numbers numerically', () => {
  const names = ['page10.png', 'page2.png', 'Page1.png'];
  assert.deepEqual([...names].sort(naturalCompare), ['Page1.png', 'page2.png', 'page10.png']);
});

test('planUpload: a single PDF', () => {
  const plan = planUpload([f('notes.pdf', 'application/pdf')]);
  assert.equal(plan.kind, 'pdf');
  assert.equal(plan.files.length, 1);
  assert.equal(plan.rejected.length, 0);
  assert.equal(plan.error, undefined);
});

test('planUpload: PDF wins over images and extra PDFs', () => {
  const plan = planUpload([f('a.png', 'image/png'), f('one.pdf', 'application/pdf'), f('two.pdf', 'application/pdf')]);
  assert.equal(plan.kind, 'pdf');
  assert.equal(plan.files[0].name, 'one.pdf');
  assert.equal(plan.rejected.length, 2);
});

test('planUpload: images sorted naturally, unsupported rejected', () => {
  const plan = planUpload([f('p10.jpg', 'image/jpeg'), f('readme.txt', 'text/plain'), f('p2.jpg', 'image/jpeg')]);
  assert.equal(plan.kind, 'image');
  assert.deepEqual(plan.files.map(x => x.name), ['p2.jpg', 'p10.jpg']);
  assert.equal(plan.rejected.length, 1);
  assert.equal(plan.rejected[0].file.name, 'readme.txt');
});

test('planUpload: nothing usable gives an error', () => {
  assert.ok(planUpload([]).error);
  const plan = planUpload([f('x.txt', 'text/plain')]);
  assert.equal(plan.kind, null);
  assert.match(plan.error ?? '', /PDF or images/);
});

test('uploadDisplayName', () => {
  assert.equal(uploadDisplayName([]), '');
  assert.equal(uploadDisplayName([f('notes.pdf')]), 'notes.pdf');
  assert.equal(uploadDisplayName([f('scan1.png'), f('scan2.png'), f('scan3.png')]), 'scan1 + 2 more');
});
