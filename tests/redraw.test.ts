/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRedrawResponse,
  normalizeConfidence,
  applyRedraw,
  buildRedrawRequest,
  effectiveView,
  REDRAW_CONFIDENCE_THRESHOLD,
  REDRAW_RESPONSE_SCHEMA,
} from '../src/lib/redraw.ts';
import { collectReviewItems } from '../src/lib/review.ts';

const SVG = "<svg viewBox='0 0 100 100'><circle cx='50' cy='50' r='40' fill='none' stroke='black'/></svg>";

test('parseRedrawResponse reads JSON and sanitizes the SVG', () => {
  const r = parseRedrawResponse(JSON.stringify({ svg: SVG, confidence: 0.85, notes: 'Clear  circle.' }));
  assert.ok(r);
  assert.equal(r.confidence, 0.85);
  assert.equal(r.notes, 'Clear circle.');
  assert.match(r.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100">/);
  assert.match(r.svg, /<circle cx="50" cy="50" r="40" fill="none" stroke="black"\/>/);
});

test('parseRedrawResponse accepts fenced JSON and stray text around it', () => {
  const fenced = parseRedrawResponse('```json\n' + JSON.stringify({ svg: SVG, confidence: 0.9 }) + '\n```');
  assert.ok(fenced);
  assert.equal(fenced.confidence, 0.9);
  const stray = parseRedrawResponse('Here you go: ' + JSON.stringify({ svg: SVG, confidence: '75' }) + ' Done.');
  assert.ok(stray);
  assert.equal(stray.confidence, 0.75);
});

test('parseRedrawResponse repairs unescaped backslashes', () => {
  const raw = `{"svg": "${SVG}", "confidence": 0.8, "notes": "label \\(x^2\\) shown as x²"}`;
  const r = parseRedrawResponse(raw);
  assert.ok(r);
  assert.equal(r.confidence, 0.8);
});

test('parseRedrawResponse falls back to a bare <svg> in the text', () => {
  const r = parseRedrawResponse(`I drew it:\n${SVG}\nconfidence: 0.6`);
  assert.ok(r);
  assert.equal(r.confidence, 0.6);
  assert.match(r.svg, /<circle /);
  const noConf = parseRedrawResponse(SVG);
  assert.ok(noConf);
  assert.equal(noConf.confidence, 0);
});

test('parseRedrawResponse returns null when no usable SVG remains', () => {
  assert.equal(parseRedrawResponse(''), null);
  assert.equal(parseRedrawResponse('{"svg": "", "confidence": 1}'), null);
  assert.equal(parseRedrawResponse('{"svg": "<svg><script>alert(1)</script></svg>", "confidence": 1}'), null);
  assert.equal(parseRedrawResponse('no drawing here'), null);
});

test('parseRedrawResponse strips dangerous content from an otherwise good SVG', () => {
  const evil = "<svg onload='x()'><script>alert(1)</script><rect width='10' height='10' onclick='y()'/></svg>";
  const r = parseRedrawResponse(JSON.stringify({ svg: evil, confidence: 0.9 }));
  assert.ok(r);
  assert.doesNotMatch(r.svg, /onload|onclick|script|alert/);
});

test('normalizeConfidence maps to 0..1', () => {
  assert.equal(normalizeConfidence(0.5), 0.5);
  assert.equal(normalizeConfidence(85), 0.85);
  assert.equal(normalizeConfidence('0.3'), 0.3);
  assert.equal(normalizeConfidence(1000), 1);
  assert.equal(normalizeConfidence(-1), 0);
  assert.equal(normalizeConfidence('high'), 0);
  assert.equal(normalizeConfidence(undefined), 0);
});

test('applyRedraw gates on confidence', () => {
  assert.deepEqual(applyRedraw(null), { redrawStatus: 'failed' });
  assert.deepEqual(applyRedraw({ svg: '', confidence: 1 }), { redrawStatus: 'failed' });

  const low = applyRedraw({ svg: '<svg/>', confidence: REDRAW_CONFIDENCE_THRESHOLD - 0.01 });
  assert.equal(low.redrawStatus, 'low-confidence');
  assert.equal(low.redrawView, 'image');
  assert.equal(low.redrawSvg, '<svg/>');

  const ok = applyRedraw({ svg: '<svg/>', confidence: REDRAW_CONFIDENCE_THRESHOLD });
  assert.equal(ok.redrawStatus, 'ok');
  assert.equal(ok.redrawView, 'redrawn');
  assert.equal(ok.redrawConfidence, REDRAW_CONFIDENCE_THRESHOLD);

  // Custom threshold
  assert.equal(applyRedraw({ svg: '<svg/>', confidence: 0.5 }, 0.4).redrawStatus, 'ok');
});

test('effectiveView defaults to the image unless a redraw exists', () => {
  assert.equal(effectiveView({}), 'image');
  assert.equal(effectiveView({ redrawView: 'redrawn' }), 'image');
  assert.equal(effectiveView({ redrawSvg: '  ', redrawView: 'both' }), 'image');
  assert.equal(effectiveView({ redrawSvg: '<svg/>' }), 'image');
  assert.equal(effectiveView({ redrawSvg: '<svg/>', redrawView: 'redrawn' }), 'redrawn');
  assert.equal(effectiveView({ redrawSvg: '<svg/>', redrawView: 'both' }), 'both');
});

test('buildRedrawRequest sends the crop, an aspect-matched viewBox and the JSON schema', () => {
  const req = buildRedrawRequest({
    cropBase64: 'data:image/jpeg;base64,QUJD',
    width: 400,
    height: 200,
    title: 'Graph of \\(y = x^2\\)',
    alt: 'A parabola.',
  }) as {
    contents: Array<{ parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }>;
    config: { responseMimeType: string; responseSchema: unknown };
  };
  const parts = req.contents[0].parts;
  assert.match(parts[0].text || '', /viewBox="0 0 1000 500"/);
  assert.doesNotMatch(parts[0].text || '', /\\\(/); // context is plain words, no LaTeX
  assert.match(parts[0].text || '', /A parabola\./);
  assert.deepEqual(parts[1].inlineData, { mimeType: 'image/jpeg', data: 'QUJD' });
  assert.equal(req.config.responseMimeType, 'application/json');
  assert.deepEqual(req.config.responseSchema, REDRAW_RESPONSE_SCHEMA);
});

test('review queue lists low-confidence redraws only', () => {
  const items = collectReviewItems([
    {
      pageNumber: 1,
      status: 'ok',
      markdown: '',
      diagrams: [
        { id: 'diag-0', alt: 'A circle.', title: '', needsReview: false, autoDetected: false, redrawStatus: 'low-confidence', redrawConfidence: 0.4 },
        { id: 'diag-1', alt: 'A square.', title: '', needsReview: false, autoDetected: false, redrawStatus: 'ok', redrawConfidence: 0.9 },
        { id: 'diag-2', alt: 'A line.', title: '', needsReview: false, autoDetected: false, redrawStatus: 'reviewed', redrawConfidence: 0.5 },
      ],
    },
  ]);
  const redraw = items.filter((i) => i.kind === 'figure-redraw');
  assert.equal(redraw.length, 1);
  assert.equal(redraw[0].target, 'diag-0');
  assert.match(redraw[0].message, /Figure 1/);
  assert.match(redraw[0].message, /40% confidence/);
});
