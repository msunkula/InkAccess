/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  focusFigureMarker,
  windowAround,
  repairJsonBackslashes,
  restoreLatexEscapes,
  parseFigureDescription,
  altFromDescription,
  splitDataUrl,
  buildDescribeRequest,
  describeFigure,
  mapWithConcurrency,
} from '../src/lib/describe.ts';
import { THIS_FIGURE_MARKER } from '../src/lib/prompts.ts';

const page = [
  '## 1. Parabolas',
  '',
  'The graph below shows \\(y = x^2\\).',
  '',
  '[[FIGURE 0: a parabola [0, 1]]]',
  '',
  'Compare with the line.',
  '',
  '[[FIGURE 1: a straight line]]',
].join('\n');

test('focusFigureMarker marks only the requested figure and neutralizes the rest', () => {
  const one = focusFigureMarker(page, 1);
  assert.equal(one.found, true);
  assert.ok(one.text.includes(THIS_FIGURE_MARKER));
  assert.ok(one.text.includes('[another figure]'));
  assert.ok(!one.text.includes('[[FIGURE'));
  assert.ok(one.text.indexOf('[another figure]') < one.text.indexOf(THIS_FIGURE_MARKER));

  const zero = focusFigureMarker(page, 0);
  assert.ok(zero.text.indexOf(THIS_FIGURE_MARKER) < zero.text.indexOf('[another figure]'));
  assert.ok(zero.text.includes('Compare with the line.'), 'single ] inside a description does not end the marker early');
});

test('focusFigureMarker appends the marker when the figure has none', () => {
  const r = focusFigureMarker('Just text.', 3);
  assert.equal(r.found, false);
  assert.ok(r.text.endsWith(THIS_FIGURE_MARKER));
});

test('windowAround keeps the needle and respects the limit', () => {
  const text = `${'a'.repeat(5000)}NEEDLE${'b'.repeat(5000)}`;
  const w = windowAround(text, 'NEEDLE', 1000);
  assert.ok(w.includes('NEEDLE'));
  assert.ok(w.length <= 1002);
  assert.equal(windowAround('short', 'x', 1000), 'short');
});

test('repairJsonBackslashes doubles lone LaTeX backslashes only', () => {
  assert.equal(repairJsonBackslashes('{"t":"\\alpha"}'), '{"t":"\\\\alpha"}');
  assert.equal(repairJsonBackslashes('{"t":"\\\\beta \\"q\\" \\u00e9"}'), '{"t":"\\\\beta \\"q\\" \\u00e9"}');
  assert.equal(JSON.parse(repairJsonBackslashes('{"t":"\\(x^2\\)"}')).t, '\\(x^2\\)');
});

test('restoreLatexEscapes undoes JSON escapes that ate LaTeX commands', () => {
  assert.equal(restoreLatexEscapes('\frac and \theta and \nabla and \x08eta'), '\\frac and \\theta and \\nabla and \\beta');
  assert.equal(restoreLatexEscapes('line\n\nNext'), 'line\n\nNext');
});

test('parseFigureDescription handles clean, fenced, noisy and malformed answers', () => {
  assert.deepEqual(parseFigureDescription('{"title":"Graph of \\\\(y=x^2\\\\)","description":"A parabola."}'), {
    title: 'Graph of \\(y=x^2\\)',
    description: 'A parabola.',
  });
  assert.deepEqual(parseFigureDescription('```json\n{"title":"T","description":"D"}\n```'), { title: 'T', description: 'D' });
  assert.deepEqual(parseFigureDescription('Sure! Here it is: {"title":"T","description":"D"} Hope this helps.'), { title: 'T', description: 'D' });
  // Unescaped LaTeX backslashes (invalid JSON, or valid but with \f / \t escapes)
  assert.equal(parseFigureDescription('{"title":"Plot of \\alpha","description":"x"}')?.title, 'Plot of \\alpha');
  assert.equal(parseFigureDescription('{"title":"\\frac{1}{2}","description":"\\theta"}')?.title, '\\frac{1}{2}');
  assert.equal(parseFigureDescription('{"title":"\\frac{1}{2}","description":"\\theta"}')?.description, '\\theta');
  // Older field names and missing fields
  assert.deepEqual(parseFigureDescription('{"suggestedTitle":"T","refinedAlt":"D"}'), { title: 'T', description: 'D' });
  assert.deepEqual(parseFigureDescription('{"description":"Only D"}'), { title: '', description: 'Only D' });
  assert.deepEqual(parseFigureDescription('[{"title":"T","description":"D"}]'), { title: 'T', description: 'D' });
  // Truncated JSON
  assert.deepEqual(parseFigureDescription('{"title":"Cut off","description":"Half a sent'), { title: 'Cut off', description: 'Half a sent' });
  // Prose
  assert.deepEqual(parseFigureDescription('A circle with radius r.'), { title: '', description: 'A circle with radius r.' });
  assert.equal(parseFigureDescription(''), null);
  assert.equal(parseFigureDescription('{}'), null);
});

test('altFromDescription makes plain words from the title, else the first sentence', () => {
  assert.equal(altFromDescription({ title: 'Graph of \\(y = x^2\\)', description: '' }), 'Graph of y equals x squared.');
  assert.equal(altFromDescription({ title: '', description: 'A unit circle. It has radius 1.' }), 'A unit circle.');
});

test('splitDataUrl separates MIME type and payload', () => {
  assert.deepEqual(splitDataUrl('data:image/jpeg;base64,QUJD'), { mimeType: 'image/jpeg', data: 'QUJD' });
  assert.deepEqual(splitDataUrl('QUJD'), { mimeType: 'image/png', data: 'QUJD' });
});

test('buildDescribeRequest sends the crop, the focused page and a JSON response schema', () => {
  const req = buildDescribeRequest({ cropBase64: 'data:image/png;base64,AAAA', pageMarkdown: page, figureIndex: 0, userAlt: 'my "graph"' }) as {
    contents: { parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }[];
    config: { responseMimeType: string; responseSchema: { properties: Record<string, unknown> } };
  };
  const parts = req.contents[0].parts;
  assert.ok(parts[0].text?.includes(THIS_FIGURE_MARKER));
  assert.ok(parts[0].text?.includes("my 'graph'"));
  assert.deepEqual(parts[1].inlineData, { mimeType: 'image/png', data: 'AAAA' });
  assert.equal(req.config.responseMimeType, 'application/json');
  assert.deepEqual(Object.keys(req.config.responseSchema.properties), ['title', 'description']);
});

test('describeFigure posts to the proxy and derives the alt text', async () => {
  let body: Record<string, unknown> = {};
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ text: '{"title":"Graph of \\\\(x^2\\\\)","description":"A parabola opening up."}' }), { status: 200 });
  };
  const r = await describeFigure({ cropBase64: 'data:image/png;base64,AAAA', pageMarkdown: page, figureIndex: 1, requestOptions: { fetchImpl } });
  assert.equal(r.title, 'Graph of \\(x^2\\)');
  assert.equal(r.description, 'A parabola opening up.');
  assert.equal(r.alt, 'Graph of x squared.');
  assert.ok((body.config as Record<string, unknown>).responseSchema);

  const bad = async () => new Response(JSON.stringify({ text: '' }), { status: 200 });
  await assert.rejects(describeFigure({ cropBase64: 'x', pageMarkdown: '', figureIndex: 0, requestOptions: { fetchImpl: bad } }));
});

test('mapWithConcurrency keeps order and limits parallel calls', async () => {
  let inFlight = 0;
  let peak = 0;
  const out = await mapWithConcurrency([5, 1, 4, 2, 3], 2, async (n, i) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, n));
    inFlight -= 1;
    return `${i}:${n}`;
  });
  assert.deepEqual(out, ['0:5', '1:1', '2:4', '3:2', '4:3']);
  assert.equal(peak, 2);
  assert.deepEqual(await mapWithConcurrency([], 2, async () => 1), []);
});
