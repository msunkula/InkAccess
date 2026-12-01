/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPageHtml,
  cleanModelMarkdown,
  figureMarkers,
  markdownToHtml,
  markdownToPlainText,
  normalizeDoubledMathDelimiters,
  normalizeMathDelimiters,
  reconcileFigureMarkers,
  restoreMissingFigures,
  stripOuterCodeFence,
} from '../src/lib/markdown.ts';

const sel = (ymin: number, alt?: string) => ({ bounds: { ymin }, alt });

test('headings map to h4/h5/h6', () => {
  assert.equal(markdownToHtml('## 24. What is Cauchyness good for?'), '<h4>24. What is Cauchyness good for?</h4>');
  assert.equal(markdownToHtml('# Title'), '<h4>Title</h4>');
  assert.equal(markdownToHtml('### Sub'), '<h5>Sub</h5>');
  assert.equal(markdownToHtml('#### Minor'), '<h6>Minor</h6>');
  assert.equal(markdownToHtml('###### Tiny ##'), '<h6>Tiny</h6>');
  assert.equal(markdownToHtml('#hashtag'), '<p>#hashtag</p>');
});

test('paragraphs, soft and hard line breaks', () => {
  assert.equal(markdownToHtml('one\ntwo\n\nthree'), '<p>one\ntwo</p>\n<p>three</p>');
  assert.equal(markdownToHtml('one  \ntwo'), '<p>one<br>\ntwo</p>');
});

test('bold, italic and code', () => {
  assert.equal(
    markdownToHtml('**Definition:** a *sup* is _least_ and `x_1*y`'),
    '<p><strong>Definition:</strong> a <em>sup</em> is <em>least</em> and <code>x_1*y</code></p>',
  );
  assert.equal(markdownToHtml('snake_case_name stays'), '<p>snake_case_name stays</p>');
  assert.equal(markdownToHtml('2*3*4'), '<p>2*3*4</p>');
});

test('math is protected from emphasis and kept verbatim', () => {
  const html = markdownToHtml('Let \\( a_n * b_n \\) and \\( x_1 \\) with *real* \\(f_*\\)');
  assert.equal(html, '<p>Let \\( a_n * b_n \\) and \\( x_1 \\) with <em>real</em> \\(f_*\\)</p>');
  const display = markdownToHtml('\\[\n\\sum_{i=1}^n a_i < **b**\n\\]');
  assert.equal(display, '<p>\\[\n\\sum_{i=1}^n a_i &lt; **b**\n\\]</p>');
});

test('math with matrix ampersands is escaped but intact', () => {
  assert.equal(
    markdownToHtml('\\[ \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\]'),
    '<p>\\[ \\begin{pmatrix} a &amp; b \\\\ c &amp; d \\end{pmatrix} \\]</p>',
  );
});

test('dollar math is normalized; currency is left alone', () => {
  assert.equal(markdownToHtml('Let $x_1$ be'), '<p>Let \\(x_1\\) be</p>');
  assert.equal(markdownToHtml('$$a_1 * b_2$$'), '<p>\\[a_1 * b_2\\]</p>');
  assert.equal(markdownToHtml('It costs $5 and $10.'), '<p>It costs $5 and $10.</p>');
  assert.equal(markdownToHtml('Escaped \\$ sign'), '<p>Escaped $ sign</p>');
  assert.equal(normalizeMathDelimiters('a $x$ and $$y$$ but `$z$` and $5'), 'a \\(x\\) and \\[y\\] but `$z$` and $5');
});

test('nested lists', () => {
  const md = '1. First\n   - a\n   - b\n2. Second\n\n- x\n  - y\n    - z';
  assert.equal(
    markdownToHtml(md),
    '<ol><li>First<ul><li>a</li><li>b</li></ul></li><li>Second</li></ol>\n' +
      '<ul><li>x<ul><li>y<ul><li>z</li></ul></li></ul></li></ul>',
  );
});

test('ordered list start number and list interrupting a paragraph', () => {
  assert.equal(markdownToHtml('3. three\n4. four'), '<ol start="3"><li>three</li><li>four</li></ol>');
  assert.equal(markdownToHtml('Steps:\n1. a\n2. b'), '<p>Steps:</p>\n<ol><li>a</li><li>b</li></ol>');
});

test('loose list items keep their later paragraphs', () => {
  assert.equal(
    markdownToHtml('- item one\n\n  more text\n- item two'),
    '<ul><li>item one<p>more text</p></li><li>item two</li></ul>',
  );
});

test('GFM tables get thead and scoped headers', () => {
  const md = '| x | \\( f(x) \\) |\n|---|:-:|\n| 1 | \\( |x| \\) |\n| 2 |';
  assert.equal(
    markdownToHtml(md),
    '<table><thead><tr><th scope="col">x</th><th scope="col">\\( f(x) \\)</th></tr></thead>' +
      '<tbody><tr><td>1</td><td>\\( |x| \\)</td></tr><tr><td>2</td><td></td></tr></tbody></table>',
  );
});

test('blockquotes render their content recursively', () => {
  assert.equal(markdownToHtml('> **Note:** hi\n> - a'), '<blockquote><p><strong>Note:</strong> hi</p><ul><li>a</li></ul></blockquote>');
});

test('raw HTML is escaped, never emitted', () => {
  const html = markdownToHtml('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('figure markers become escaped placeholders', () => {
  const html = markdownToHtml('Text before [[FIGURE 1: graph of "y" < 2 & up]] after');
  assert.equal(
    html,
    '<p>Text before</p>\n<diagram-placeholder id="diag-1" data-desc="graph of &quot;y&quot; &lt; 2 &amp; up"></diagram-placeholder>\n<p>after</p>',
  );
  assert.equal(markdownToHtml('[[FIGURE 0]]'), '<diagram-placeholder id="diag-0" data-desc=""></diagram-placeholder>');
});

test('figure markers render as descriptions in describe mode', () => {
  assert.equal(
    markdownToHtml('[[FIGURE 0: a <circle>]]', { figures: 'describe' }),
    '<div class="visual-desc"><strong>Visual Description:</strong> a &lt;circle&gt;</div>',
  );
  assert.equal(buildPageHtml('[[FIGURE 0: c]]', 'side-by-side'), '<div class="visual-desc"><strong>Visual Description:</strong> c</div>');
  assert.ok(buildPageHtml('[[FIGURE 0: c]]', 'inline-diagrams').startsWith('<diagram-placeholder id="diag-0"'));
});

test('DESCRIBE markers render the visual description block', () => {
  assert.equal(
    markdownToHtml('[[DESCRIBE: A parabola opening up, vertex at \\( (0,0) \\)]]'),
    '<div class="visual-desc"><strong>Visual Description:</strong> A parabola opening up, vertex at \\( (0,0) \\)</div>',
  );
});

test('illegible markers with and without a guess', () => {
  assert.equal(markdownToHtml('the [[illegible]] word'), '<p>the <span class="illegible">[illegible]</span> word</p>');
  assert.equal(
    markdownToHtml('the [[illegible: "converges"]] word'),
    '<p>the <span class="illegible" title="&quot;converges&quot;">[illegible]</span> word</p>',
  );
});

test('fenced code is literal', () => {
  assert.equal(markdownToHtml('```py\nx = a_b * 2 < 3\n```'), '<pre><code class="language-py">x = a_b * 2 &lt; 3</code></pre>');
});

test('private-use token characters in input cannot forge tokens', () => {
  assert.equal(markdownToHtml('a \uE0000\uE001 b \\(x\\)'), '<p>a 0 b \\(x\\)</p>');
});

test('figureMarkers lists markers in order, including duplicates', () => {
  assert.deepEqual(figureMarkers('[[FIGURE 1: b]]\ntext\n[[figure 0 - a]]\n[[FIGURE 1]]\n```\n[[FIGURE 9]]\n```'), [
    { index: 1, description: 'b' },
    { index: 0, description: 'a' },
    { index: 1, description: '' },
  ]);
});

test('markdownToPlainText strips formatting', () => {
  assert.equal(markdownToPlainText('## 1. **Limits** of \\(a_n\\) &amp; more'), '1. Limits of \\(a_n\\) &amp; more');
  assert.equal(markdownToPlainText('[[FIGURE 0: x]]\n\n# Title'), 'Title');
});

test('stripOuterCodeFence removes a wrapping fence only', () => {
  assert.equal(stripOuterCodeFence('```markdown\n## A\n```'), '## A');
  assert.equal(stripOuterCodeFence('```md\n## A'), '## A');
  assert.equal(stripOuterCodeFence('## A\n\n```py\nx\n```'), '## A\n\n```py\nx\n```');
});

test('reconcileFigureMarkers keeps known markers and inserts missing ones by ymin', () => {
  const md = 'Intro\n\n[[FIGURE 0: first]]\n\nMiddle\n\nEnd';
  const r = reconcileFigureMarkers(md, [sel(100), sel(500, 'user alt')]);
  assert.equal(r.inserted, 1);
  assert.equal(r.removed, 0);
  assert.equal(r.markdown, 'Intro\n\n[[FIGURE 0: first]]\n\n[[FIGURE 1: user alt]]\n\nMiddle\n\nEnd');
  assert.deepEqual(r.figures, [
    { selectionIndex: 0, description: 'first', needsReview: false },
    { selectionIndex: 1, description: 'user alt', needsReview: true },
  ]);
});

test('reconcileFigureMarkers drops unknown and duplicate markers', () => {
  const md = 'A [[FIGURE 0: one]] B\n\n[[FIGURE 7: ghost]]\n\n[[FIGURE 0: again]]';
  const r = reconcileFigureMarkers(md, [sel(10)]);
  assert.equal(r.removed, 2);
  assert.equal(r.inserted, 0);
  assert.equal(r.markdown, 'A\n\n[[FIGURE 0: one]]\n\nB');
  assert.deepEqual(r.figures, [{ selectionIndex: 0, description: 'one', needsReview: false }]);
});

test('reconcileFigureMarkers appends when the model placed nothing', () => {
  const r = reconcileFigureMarkers('Only text', [sel(300), sel(100)]);
  assert.equal(r.markdown, 'Only text\n\n[[FIGURE 1]]\n\n[[FIGURE 0]]');
  assert.deepEqual(r.figures.map((f) => f.selectionIndex), [1, 0]);
  assert.ok(r.figures.every((f) => f.needsReview));
});

test('restoreMissingFigures puts back markers an edit dropped', () => {
  const r = restoreMissingFigures('## A\n\n[[FIGURE 0: kept]]\n\ntext', [
    { index: 0, description: 'kept' },
    { index: 1, description: 'lost ]] one' },
    { index: -1, description: 'legacy id' },
  ]);
  assert.equal(r.restored, 1);
  assert.equal(r.markdown, '## A\n\n[[FIGURE 0: kept]]\n\ntext\n\n[[FIGURE 1: lost one]]');
  assert.equal(restoreMissingFigures('x', []).markdown, 'x');
});

test('cleanModelMarkdown strips a wrapping fence and normalizes dollars', () => {
  assert.equal(cleanModelMarkdown('```markdown\nLet $x$ be $$y$$\n```'), 'Let \\(x\\) be \\[y\\]');
});

test('doubled math delimiters are collapsed when unambiguous', () => {
  assert.equal(
    normalizeDoubledMathDelimiters('Let \\\\(x_1\\\\) and \\\\[ \\sum a_n \\\\]'),
    'Let \\(x_1\\) and \\[ \\sum a_n \\]',
  );
  // Through the full cleanup the math is then rendered intact
  assert.equal(cleanModelMarkdown('Let \\\\(a_n\\\\)'), 'Let \\(a_n\\)');
  assert.equal(markdownToHtml(cleanModelMarkdown('Let \\\\(a_n\\\\)')), '<p>Let \\(a_n\\)</p>');
});

test('doubled math delimiters are left alone when ambiguous', () => {
  // A real line break with spacing inside single-delimited math
  const lineBreak = '\\[ a \\\\[2pt] b \\]';
  assert.equal(normalizeDoubledMathDelimiters(lineBreak), lineBreak);
  // Unbalanced doubled delimiters
  const unbalanced = 'rows \\\\[3pt] only';
  assert.equal(normalizeDoubledMathDelimiters(unbalanced), unbalanced);
  // Four backslashes are a different thing entirely
  const quad = 'x \\\\\\\\(y\\\\\\\\)';
  assert.equal(normalizeDoubledMathDelimiters(quad), quad);
  // Code is never touched
  const code = '`\\\\(x\\\\)`';
  assert.equal(normalizeDoubledMathDelimiters(code), code);
  assert.equal(normalizeDoubledMathDelimiters('plain text'), 'plain text');
});
