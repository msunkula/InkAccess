/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg, accessibleSvg, viewBoxFor, MAX_SVG_CHARS } from '../src/lib/svg.ts';

const BASIC = '<svg viewBox="0 0 100 50"><line x1="0" y1="0" x2="100" y2="50" stroke="black"/><text x="5" y="10">f(x)</text></svg>';

test('sanitizeSvg keeps shapes, text and the viewBox, adds xmlns', () => {
  const out = sanitizeSvg(BASIC);
  assert.ok(out);
  assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(out, /viewBox="0 0 100 50"/);
  assert.match(out, /<line [^>]*stroke="black"\/>/);
  assert.match(out, /<text x="5" y="10">f\(x\)<\/text>/);
  assert.match(out, /<\/svg>$/);
});

test('sanitizeSvg drops scripts, styles, foreignObject and their content', () => {
  const out = sanitizeSvg(
    '<svg><script>alert(1)</script><style>*{fill:red}</style>' +
    '<foreignObject><div onclick="x()">hi</div></foreignObject>' +
    '<circle cx="5" cy="5" r="3"/></svg>'
  );
  assert.ok(out);
  assert.doesNotMatch(out, /script|alert|style|fill:red|foreignObject|div|hi</i);
  assert.match(out, /<circle /);
});

test('sanitizeSvg strips handlers, links and style attributes', () => {
  const out = sanitizeSvg(
    '<svg onload="evil()"><rect width="10" height="10" onclick="x()" style="fill:red" ' +
    'href="javascript:alert(1)" xlink:href="http://x" fill="blue"/></svg>'
  );
  assert.ok(out);
  assert.doesNotMatch(out, /onload|onclick|style=|href|javascript|evil/);
  assert.match(out, /fill="blue"/);
});

test('sanitizeSvg removes <a>, <image> and <use> (external content)', () => {
  const out = sanitizeSvg(
    '<svg><a href="http://x"><text>link</text></a><image href="http://x/y.png"/>' +
    '<use href="#p"/><path d="M0 0 L1 1"/></svg>'
  );
  assert.ok(out);
  assert.doesNotMatch(out, /<a\b|<image|<use|link|href|http:\/\/x/);
  assert.match(out, /<path d="M0 0 L1 1"\/>/);
});

test('sanitizeSvg only allows url(#id) references', () => {
  const ok = sanitizeSvg('<svg><defs><marker id="arr"><path d="M0 0"/></marker></defs><line x1="0" y1="0" x2="1" y2="1" marker-end="url(#arr)"/></svg>');
  assert.ok(ok);
  assert.match(ok, /marker-end="url\(#arr\)"/);
  const bad = sanitizeSvg('<svg><rect width="1" height="1" fill="url(http://evil/x)"/></svg>');
  assert.ok(bad);
  assert.doesNotMatch(bad, /evil|url\(/);
});

test('sanitizeSvg rejects javascript:, data: and expression() values', () => {
  const out = sanitizeSvg('<svg><rect width="1" height="1" fill="javascript:alert(1)" stroke="data:x" class="expression(alert(1))"/></svg>');
  assert.ok(out);
  assert.doesNotMatch(out, /javascript|data:|expression/);
});

test('sanitizeSvg escapes text and removes comments and CDATA', () => {
  const out = sanitizeSvg('<svg><!-- <script>x</script> --><text>a &lt; b &amp; <![CDATA[<b>]]>c</text></svg>');
  assert.ok(out);
  assert.doesNotMatch(out, /<!--|CDATA|<b>|script/);
  assert.match(out, /<text>a &lt; b &amp; c<\/text>/);
});

test('sanitizeSvg returns null for a non-svg root, nothing drawn, or oversize input', () => {
  assert.equal(sanitizeSvg('<g><path d="M0 0"/></g>'), null);
  assert.equal(sanitizeSvg('<html><svg><path d="M0 0"/></svg></html>'), null);
  assert.equal(sanitizeSvg('<svg><g></g></svg>'), null);
  assert.equal(sanitizeSvg('<svg><script><path d="M0 0"/></script></svg>'), null);
  assert.equal(sanitizeSvg(''), null);
  assert.equal(sanitizeSvg('not svg at all'), null);
  assert.equal(sanitizeSvg(`<svg><path d="${'M0 0 '.repeat(MAX_SVG_CHARS / 4)}"/></svg>`), null);
});

test('sanitizeSvg accepts a fenced answer and closes unbalanced tags', () => {
  const out = sanitizeSvg('```svg\n<svg><g><path d="M0 0"/>\n```');
  assert.ok(out);
  assert.match(out, /<\/g><\/svg>$/);
});

test('sanitizeSvg ignores content after the root element', () => {
  const out = sanitizeSvg('<svg><path d="M0 0"/></svg><svg><script>x</script></svg><img src=x onerror=alert(1)>');
  assert.ok(out);
  assert.equal((out.match(/<svg/g) || []).length, 1);
  assert.doesNotMatch(out, /img|onerror|script/);
});

test('accessibleSvg adds role, label, title and desc and scales to its container', () => {
  const out = accessibleSvg('<svg width="300" height="200" viewBox="0 0 300 200"><title>old</title><path d="M0 0"/></svg>', {
    label: 'Graph of a "parabola"',
    description: 'It opens  upward.',
  });
  assert.match(out, /role="img"/);
  assert.match(out, /aria-label="Graph of a &quot;parabola&quot;"/);
  assert.match(out, /width="100%"/);
  assert.doesNotMatch(out, /width="300"|height="200"|>old</);
  assert.match(out, /<title>Graph of a &quot;parabola&quot;<\/title><desc>It opens upward\.<\/desc>/);
  assert.match(out, /viewBox="0 0 300 200"/);
});

test('accessibleSvg returns an empty string for unusable input', () => {
  assert.equal(accessibleSvg('<script>x</script>', { label: 'x' }), '');
});

test('viewBoxFor keeps the aspect ratio with the long side at 1000', () => {
  assert.deepEqual(viewBoxFor(400, 200), { width: 1000, height: 500, viewBox: '0 0 1000 500' });
  assert.deepEqual(viewBoxFor(100, 300), { width: 333, height: 1000, viewBox: '0 0 333 1000' });
  assert.deepEqual(viewBoxFor(0, NaN), { width: 1000, height: 1000, viewBox: '0 0 1000 1000' });
});
