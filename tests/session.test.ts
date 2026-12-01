/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  FORMAT_VERSION,
  INTERRUPTED_MESSAGE,
  PROJECT_KIND,
  SessionFormatError,
  createSessionId,
  deserializeSession,
  parseProjectJson,
  projectFileName,
  pruneList,
  restoredStatus,
  serializeSession,
  sessionMeta,
  sessionName,
  toProjectJson,
  withoutOriginalFile,
} from '../src/lib/session.ts';
import type { PagePreview, PageResult } from '../src/lib/types.ts';

const preview = (n: number): PagePreview => ({ pageNumber: n, imageBase64: `data:image/png;base64,P${n}`, width: 10, height: 20 });
const okResult = (n: number): PageResult => ({
  pageNumber: n,
  imageBase64: `data:image/png;base64,P${n}`,
  markdown: `## Page ${n}\n\nLet \\(x_${n}\\)`,
  htmlContent: `<h4>Page ${n}</h4>`,
  accessibilityIssues: [],
  diagrams: [{ id: 'diag-0', originalBase64: 'o', editedBase64: 'e', alt: 'a graph', width: 80 }],
  status: 'ok',
});

const baseInput = () => ({
  id: 'abc',
  settings: { ...DEFAULT_SETTINGS, customFileName: 'Week 3' },
  originalFileName: 'notes.pdf',
  originalFileBase64: 'data:application/pdf;base64,AAAA',
  thumbnail: 'data:image/jpeg;base64,T',
  previews: [preview(1), preview(2)],
  manualSelections: { 1: [{ id: 's1', points: [], bounds: { xmin: 0, ymin: 0, xmax: 10, ymax: 10 } }] },
  results: [okResult(1)],
  now: 1000,
});

test('serialize -> project json -> parse round trip', () => {
  const record = serializeSession(baseInput());
  assert.equal(record.formatVersion, FORMAT_VERSION);
  assert.equal(record.name, 'Week 3');
  assert.equal(record.createdAt, 1000);
  assert.equal(record.updatedAt, 1000);
  assert.equal(record.inProgress, undefined);

  const text = toProjectJson(record);
  assert.equal(JSON.parse(text).kind, PROJECT_KIND);
  const back = parseProjectJson(text);
  assert.equal(back.id, 'abc');
  assert.deepEqual(back.settings, record.settings);
  assert.deepEqual(back.previews, record.previews);
  assert.deepEqual(back.manualSelections, record.manualSelections);
  assert.deepEqual(back.results, record.results);
  assert.equal(back.originalFileBase64, record.originalFileBase64);
  assert.equal(back.thumbnail, record.thumbnail);
});

test('a stored record (no kind) deserializes; missing settings get defaults', () => {
  const record = serializeSession(baseInput());
  const stored = JSON.parse(JSON.stringify(record));
  delete stored.settings.speedPreset;
  stored.settings.conversionMode = 'bogus';
  const back = deserializeSession(stored);
  assert.equal(back.settings.speedPreset, DEFAULT_SETTINGS.speedPreset);
  assert.equal(back.settings.conversionMode, DEFAULT_SETTINGS.conversionMode);
  assert.equal(back.settings.customFileName, 'Week 3');
});

test('a newer format version is rejected with a clear message', () => {
  const record = { ...serializeSession(baseInput()), kind: PROJECT_KIND, formatVersion: FORMAT_VERSION + 1 };
  assert.throws(
    () => parseProjectJson(JSON.stringify(record)),
    (err: unknown) => err instanceof SessionFormatError && /newer version/.test(err.message) && /update/.test(err.message),
  );
});

test('invalid files are rejected', () => {
  const isFormatError = (pattern: RegExp) => (err: unknown) =>
    err instanceof SessionFormatError && pattern.test(err.message);
  assert.throws(() => parseProjectJson('not json'), isFormatError(/not valid JSON/));
  assert.throws(() => parseProjectJson('[1,2]'), isFormatError(/not an InkAccess project/));
  assert.throws(() => parseProjectJson('{"hello":"world"}'), isFormatError(/not an InkAccess project/));
  const good = JSON.parse(toProjectJson(serializeSession(baseInput())));
  assert.throws(() => parseProjectJson(JSON.stringify({ ...good, formatVersion: 'one' })), isFormatError(/format version/));
  assert.throws(() => parseProjectJson(JSON.stringify({ ...good, id: '' })), isFormatError(/session id/));
  assert.throws(() => parseProjectJson(JSON.stringify({ ...good, previews: [{ pageNumber: 1 }] })), isFormatError(/page images/));
  assert.throws(() => parseProjectJson(JSON.stringify({ ...good, results: 'x' })), isFormatError(/converted pages/));
  assert.throws(() => deserializeSession({ ...good, kind: 'something-else' }), isFormatError(/not an InkAccess project/));
});

test('restoredStatus marks unfinished pages as interrupted only for a running save', () => {
  const previews = [preview(1), preview(2), preview(3)];
  const processing = { ...okResult(3), status: 'processing' } as unknown as PageResult;

  const running = restoredStatus([okResult(1), processing], previews, true);
  assert.deepEqual(running.map(r => [r.pageNumber, r.status]), [[1, 'ok'], [2, 'interrupted'], [3, 'interrupted']]);
  assert.equal(running[1].error, INTERRUPTED_MESSAGE);
  assert.equal(running[1].imageBase64, previews[1].imageBase64);

  const idle = restoredStatus([okResult(1)], previews, false);
  assert.deepEqual(idle.map(r => [r.pageNumber, r.status]), [[1, 'ok']]);

  const legacy = { ...okResult(2) } as Partial<PageResult>;
  delete legacy.status;
  assert.equal(restoredStatus([legacy as PageResult], previews, false)[0].status, 'ok');

  const kept = { ...okResult(2), status: 'error' as const, error: 'boom' };
  assert.equal(restoredStatus([kept], previews, true).find(r => r.pageNumber === 2)?.error, 'boom');
});

test('pruneList keeps the newest sessions and the protected one', () => {
  const metas = Array.from({ length: 13 }, (_, i) => ({ id: `s${i}`, updatedAt: i }));
  assert.deepEqual(pruneList(metas, 10).sort(), ['s0', 's1', 's2']);
  assert.deepEqual(pruneList(metas, 10, 's0').sort(), ['s1', 's2', 's3']);
  assert.deepEqual(pruneList(metas.slice(0, 4), 10), []);
});

test('projectFileName sanitizes names', () => {
  assert.equal(projectFileName('Week 3'), 'Week 3.inkaccess.json');
  assert.equal(projectFileName('a/b:c*?.pdf'), 'a_b_c_.inkaccess.json');
  assert.equal(projectFileName('  '), 'inkaccess-project.inkaccess.json');
  assert.equal(projectFileName('x.inkaccess.json'), 'x.inkaccess.json');
  assert.equal(projectFileName('...hidden'), 'hidden.inkaccess.json');
});

test('names, metadata, ids and dropping the original file', () => {
  assert.equal(sessionName('', 'Lecture 4.pdf'), 'Lecture 4');
  assert.equal(sessionName('Final.html', 'x.pdf'), 'Final');
  assert.equal(sessionName('', ''), 'Untitled notes');

  const record = serializeSession({ ...baseInput(), inProgress: true });
  assert.equal(record.inProgress, true);
  assert.deepEqual(sessionMeta(record), { id: 'abc', name: 'Week 3', updatedAt: 1000, pageCount: 2, thumbnail: record.thumbnail });
  const slim = withoutOriginalFile(record);
  assert.equal(slim.originalFileBase64, undefined);
  assert.equal(record.originalFileBase64 !== undefined, true);
  assert.equal(JSON.parse(toProjectJson(record)).inProgress, undefined);

  const a = createSessionId();
  const b = createSessionId();
  assert.ok(a.length > 8);
  assert.notEqual(a, b);
});
