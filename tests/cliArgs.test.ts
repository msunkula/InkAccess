/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLI_DEFAULT_MODEL,
  classifyPath,
  nodeSanitizeHtml,
  parseCliArgs,
  parsePageRanges,
  planJobs,
  resolvePages,
  safeFileBase,
  titleFromMarkdown,
  usageText,
} from '../src/lib/cliArgs.ts';

test('parseCliArgs: defaults with a single input', () => {
  const o = parseCliArgs(['notes.pdf']);
  assert.deepEqual(o.errors, []);
  assert.deepEqual(o.inputs, ['notes.pdf']);
  assert.equal(o.outDir, 'out');
  assert.equal(o.model, CLI_DEFAULT_MODEL);
  assert.deepEqual(o.formats, ['html']);
  assert.equal(o.mode, 'inline-diagrams');
  assert.equal(o.detect, 'gemini-ink');
  assert.equal(o.speed, 'quality');
  assert.equal(o.layout, 'paginated');
  assert.equal(o.math, 'prerendered');
  assert.equal(o.redraw, false);
  assert.equal(o.snapToInk, true);
  assert.equal(o.embedOriginal, true);
  assert.equal(o.concurrency, 2);
  assert.equal(o.pages, null);
  assert.equal(o.help, false);
});

test('parseCliArgs: separate and = value forms, short aliases', () => {
  const a = parseCliArgs(['--out', 'dist', '--model', 'gemini-3.8-pro', 'a.pdf']);
  const b = parseCliArgs(['--out=dist', '--model=gemini-3.8-pro', 'a.pdf']);
  const c = parseCliArgs(['-o', 'dist', '-m', 'gemini-3.8-pro', 'a.pdf']);
  for (const o of [a, b, c]) {
    assert.deepEqual(o.errors, []);
    assert.equal(o.outDir, 'dist');
    assert.equal(o.model, 'gemini-3.8-pro');
    assert.deepEqual(o.inputs, ['a.pdf']);
  }
});

test('parseCliArgs: format lists are validated, deduplicated and ordered', () => {
  assert.deepEqual(parseCliArgs(['x.pdf', '--format', 'tex,html,md,html']).formats, ['html', 'md', 'tex']);
  assert.deepEqual(parseCliArgs(['x.pdf', '-f', 'markdown,latex']).formats, ['md', 'tex']);
  assert.deepEqual(parseCliArgs(['x.pdf', '--format=all']).formats, ['html', 'md', 'tex', 'lms']);
  const bad = parseCliArgs(['x.pdf', '--format', 'html,docx']);
  assert.equal(bad.errors.length, 1);
  assert.match(bad.errors[0], /docx/);
});

test('parseCliArgs: enum options and switches', () => {
  const o = parseCliArgs([
    'x.pdf', '--mode', 'transcription', '--detect', 'ink-only', '--speed', 'turbo', '--layout', 'continuous',
    '--math', 'script', '--redraw', '--no-snap', '--no-original', '-c', '3', '--name', 'Week 1',
  ]);
  assert.deepEqual(o.errors, []);
  assert.equal(o.mode, 'transcription');
  assert.equal(o.detect, 'ink-only');
  assert.equal(o.speed, 'turbo');
  assert.equal(o.layout, 'continuous');
  assert.equal(o.math, 'script');
  assert.equal(o.redraw, true);
  assert.equal(o.snapToInk, false);
  assert.equal(o.embedOriginal, false);
  assert.equal(o.concurrency, 3);
  assert.equal(o.name, 'Week 1');
});

test('parseCliArgs: invalid values, missing values and unknown flags are errors', () => {
  assert.match(parseCliArgs(['x.pdf', '--mode', 'fancy']).errors[0], /--mode/);
  assert.match(parseCliArgs(['x.pdf', '--model', 'gpt-4']).errors[0], /Unknown model/);
  assert.match(parseCliArgs(['x.pdf', '--out']).errors[0], /needs a value/);
  assert.match(parseCliArgs(['--out', '--model', 'gemini-3.8-pro', 'x.pdf']).errors[0], /--out needs a value/);
  assert.match(parseCliArgs(['x.pdf', '--out=']).errors[0], /needs a value/);
  assert.match(parseCliArgs(['x.pdf', '--frobnicate']).errors[0], /Unknown option --frobnicate/);
  assert.match(parseCliArgs(['x.pdf', '--redraw=yes']).errors[0], /does not take a value/);
  assert.match(parseCliArgs(['x.pdf', '-c', '9']).errors[0], /concurrency/);
  assert.match(parseCliArgs(['x.pdf', '--pages', '3-1']).errors[0], /Invalid page range/);
});

test('parseCliArgs: no inputs is an error unless --help', () => {
  assert.match(parseCliArgs([]).errors[0], /No input files/);
  const help = parseCliArgs(['--help']);
  assert.equal(help.help, true);
  assert.deepEqual(help.errors, []);
  assert.equal(parseCliArgs(['-h']).help, true);
});

test('parseCliArgs: everything after -- is an input', () => {
  const o = parseCliArgs(['--out', 'o', '--', '--weird-name.png', 'b.png']);
  assert.deepEqual(o.errors, []);
  assert.deepEqual(o.inputs, ['--weird-name.png', 'b.png']);
});

test('parsePageRanges / resolvePages', () => {
  const parsed = parsePageRanges('1-3, 5,8-');
  assert.ok('ranges' in parsed);
  if ('ranges' in parsed) {
    assert.deepEqual(parsed.ranges, [{ from: 1, to: 3 }, { from: 5, to: 5 }, { from: 8, to: null }]);
    assert.deepEqual(resolvePages(parsed.ranges, 10), [1, 2, 3, 5, 8, 9, 10]);
    assert.deepEqual(resolvePages(parsed.ranges, 4), [1, 2, 3]);
  }
  assert.deepEqual(resolvePages(null, 3), [1, 2, 3]);
  assert.ok('error' in parsePageRanges('0'));
  assert.ok('error' in parsePageRanges('a-b'));
  assert.ok('error' in parsePageRanges(''));
});

test('classifyPath / planJobs: PDFs are separate documents, images form one sorted document', () => {
  assert.equal(classifyPath('C:\\scans\\Notes.PDF'), 'pdf');
  assert.equal(classifyPath('dir/page.JPG'), 'image');
  assert.equal(classifyPath('readme.txt'), null);

  const { jobs, errors } = planJobs(['b.pdf', 'scans/page10.png', 'scans/page2.png', 'a.pdf', 'notes.txt']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /notes\.txt/);
  assert.deepEqual(jobs.map(j => j.kind), ['pdf', 'pdf', 'image']);
  assert.deepEqual(jobs[0], { kind: 'pdf', files: ['b.pdf'], originalName: 'b.pdf' });
  assert.deepEqual(jobs[2].files, ['scans/page2.png', 'scans/page10.png']);
  assert.equal(jobs[2].originalName, 'page2.png');

  assert.match(planJobs(['a.pdf', 'b.pdf'], 'Custom').errors[0], /--name/);
  assert.deepEqual(planJobs(['a.png', 'b.png'], 'Custom').errors, []);
});

test('titleFromMarkdown: first heading or line, Markdown stripped, math spoken', () => {
  assert.equal(titleFromMarkdown('## Lecture 3: **Limits**\n\nText'), 'Lecture 3: Limits');
  assert.equal(titleFromMarkdown('[[FIGURE 0: a graph]]\n\n1. Find \\(x^2\\)'), 'Find x squared');
  assert.equal(titleFromMarkdown(''), 'Untitled Document');
  assert.equal(titleFromMarkdown(undefined, 'Notes'), 'Notes');
  assert.ok(titleFromMarkdown('# ' + 'word '.repeat(40)).length <= 103);
});

test('nodeSanitizeHtml removes scripts, handlers and javascript: URLs but keeps content', () => {
  const dirty = '<p onclick="x()">Hi <a href="javascript:alert(1)">link</a></p><script>alert(1)</script>'
    + '<iframe src="https://e.x"></iframe><img src="data:image/png;base64,AAA" alt="ok" onerror=\'y()\'>';
  const clean = nodeSanitizeHtml(dirty);
  assert.doesNotMatch(clean, /script|onclick|onerror|javascript:|iframe/i);
  assert.match(clean, /<p>Hi <a>link<\/a><\/p>/);
  assert.match(clean, /<img src="data:image\/png;base64,AAA" alt="ok">/);
  assert.equal(nodeSanitizeHtml(null), '');
  assert.equal(nodeSanitizeHtml('<h4>\\(x\\)</h4>'), '<h4>\\(x\\)</h4>');
});

test('safeFileBase and usageText', () => {
  assert.equal(safeFileBase('Accessible_a/b:c?'), 'Accessible_a_b_c_');
  assert.equal(safeFileBase('   '), 'Accessible_Document');
  const usage = usageText();
  assert.match(usage, /npm run convert --/);
  assert.match(usage, /--format/);
});
