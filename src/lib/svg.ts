/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Strict, string-based SVG sanitizer for model-drawn figures (the "Redraw" pass), plus
 * helpers that make an SVG accessible (role="img", <title>, <desc>).
 *
 * The sanitizer re-serializes from a small tokenizer instead of trusting the input:
 * - only an allowlist of drawing elements and presentation attributes survives,
 * - script/style/foreignObject/... are dropped with their whole subtree,
 * - no href/xlink:href, no style attributes, no event handlers, no external url(...),
 * - comments, CDATA, processing instructions and doctypes are removed,
 * - text is re-escaped and the output is always balanced.
 * The result must have a single <svg> root, else the sanitizer returns null.
 *
 * Pure code: safe to import from Node tests.
 */

import { escapeAttr, escapeHtml } from './html.ts';

/** Longest SVG accepted (characters). */
export const MAX_SVG_CHARS = 200_000;
/** Longest attribute value accepted (path data can be long). */
const MAX_ATTR_CHARS = 50_000;
/** Deepest nesting kept. */
const MAX_DEPTH = 32;

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'title', 'desc', 'defs', 'marker',
]);

/** Elements removed together with everything inside them. */
const DROP_SUBTREE = new Set([
  'script', 'style', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas',
  'image', 'use', 'a', 'animate', 'animatemotion', 'animatetransform', 'set', 'handler', 'listener',
  'filter', 'pattern', 'mask', 'clippath', 'lineargradient', 'radialgradient', 'symbol', 'switch',
  'metadata', 'html', 'body', 'head', 'math', 'font', 'font-face',
]);

/** Elements that never have children (self-closing in the output). */
const VOID_ELEMENTS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

/** Lower-cased name -> the canonical (case-correct) attribute name written back. */
const ALLOWED_ATTRS = new Map<string, string>(
  [
    'viewBox', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
    'width', 'height', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray',
    'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-opacity', 'stroke-opacity',
    'fill-rule', 'opacity', 'font-size', 'font-family', 'font-weight', 'font-style',
    'text-anchor', 'dominant-baseline', 'dx', 'dy', 'id', 'marker-start', 'marker-mid',
    'marker-end', 'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits',
    'preserveAspectRatio', 'xmlns', 'vector-effect',
  ].map((name) => [name.toLowerCase(), name]),
);

/** Attributes whose value may only be `url(#local-id)` or a plain paint / keyword. */
const URL_ATTRS = new Set(['fill', 'stroke', 'marker-start', 'marker-mid', 'marker-end']);

const SVG_NS = 'http://www.w3.org/2000/svg';

const decodeEntities = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_m, dec: string) => safeCodePoint(Number(dec)))
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, '\u00a0')
    .replace(/&amp;/gi, '&');

function safeCodePoint(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 0x10ffff) return '';
  try {
    return String.fromCodePoint(n);
  } catch {
    return '';
  }
}

/** True when an (entity-decoded) attribute value is acceptable for `name`. */
function safeAttrValue(name: string, value: string): boolean {
  if (value.length > MAX_ATTR_CHARS) return false;
  const compact = value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  if (compact.includes('javascript:') || compact.includes('vbscript:') || compact.includes('data:')) return false;
  if (compact.includes('expression(') || /[<>]/.test(value)) return false;
  const urls = compact.match(/url\(/g);
  if (urls) {
    if (!URL_ATTRS.has(name)) return false;
    // Only local references: url(#id)
    if (!/^url\(#[a-z_][\w.-]*\)$/i.test(value.trim())) return false;
  }
  if (name === 'id') return /^[a-z_][\w.-]{0,63}$/i.test(value.trim());
  if (name === 'xmlns') return value.trim() === SVG_NS;
  return true;
}

interface OpenTag {
  name: string;
  attrs: Array<[string, string]>;
  selfClosing: boolean;
}

const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseOpenTag(body: string): OpenTag | null {
  const m = /^([a-zA-Z][\w:.-]*)([\s\S]*?)(\/?)$/.exec(body.trim());
  if (!m) return null;
  const attrs: Array<[string, string]> = [];
  for (const a of m[2].matchAll(ATTR_RE)) {
    attrs.push([a[1], a[2] ?? a[3] ?? a[4] ?? '']);
  }
  return { name: m[1], attrs, selfClosing: m[3] === '/' };
}

/** Local element name, lower-cased, without any namespace prefix. */
const localName = (name: string): string => name.toLowerCase().replace(/^[\w.-]*:/, '');

/**
 * Sanitize model-written SVG markup. Returns a balanced SVG string with a single <svg>
 * root (xmlns added), or null when nothing usable remains.
 */
export function sanitizeSvg(input: string): string | null {
  if (typeof input !== 'string') return null;
  let src = input.trim();
  if (!src || src.length > MAX_SVG_CHARS) return null;
  // Strip an outer code fence the model may add
  const fence = /^```[\w-]*\s*\n([\s\S]*?)\n?```$/.exec(src);
  if (fence) src = fence[1].trim();
  src = src
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?(?:\]\]>|$)/g, '')
    .replace(/<\?[\s\S]*?(?:\?>|$)/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<![\s\S]*?>/g, '');

  const out: string[] = [];
  const stack: string[] = [];
  let dropDepth = 0; // > 0 while inside a dropped subtree
  const dropStack: string[] = [];
  let rootSeen = false;
  let rootClosed = false;

  const tagRe = /<\/?[a-zA-Z][^<>]*>|<|[^<]+/g;
  for (const m of src.matchAll(tagRe)) {
    const token = m[0];
    if (rootClosed) break;

    if (token.startsWith('</')) {
      const name = localName(token.slice(2, -1).trim());
      if (dropDepth > 0) {
        if (dropStack[dropStack.length - 1] === name) {
          dropStack.pop();
          dropDepth -= 1;
        }
        continue;
      }
      const at = stack.lastIndexOf(name);
      if (at < 0) continue; // stray closing tag
      while (stack.length > at) {
        const closed = stack.pop()!;
        out.push(`</${closed}>`);
      }
      if (stack.length === 0 && rootSeen) rootClosed = true;
      continue;
    }

    if (token.startsWith('<') && token.length > 1) {
      const tag = parseOpenTag(token.slice(1, -1));
      if (!tag) continue;
      const name = localName(tag.name);
      if (dropDepth > 0) {
        if (!tag.selfClosing && DROP_SUBTREE.has(name)) {
          dropStack.push(name);
          dropDepth += 1;
        }
        continue;
      }
      if (DROP_SUBTREE.has(name) || !ALLOWED_ELEMENTS.has(name)) {
        // Unknown or dangerous: drop dangerous ones with their content, unwrap unknown ones
        if (DROP_SUBTREE.has(name) && !tag.selfClosing) {
          dropStack.push(name);
          dropDepth += 1;
        }
        continue;
      }
      if (!rootSeen) {
        if (name !== 'svg') return null; // the root must be <svg>
        rootSeen = true;
      } else if (stack.length === 0) {
        break; // content after the root
      }
      if (stack.length >= MAX_DEPTH) continue;

      const attrs: string[] = [];
      const seen = new Set<string>();
      for (const [rawName, rawValue] of tag.attrs) {
        const lower = rawName.toLowerCase();
        if (lower.startsWith('on') || lower.includes(':')) continue; // handlers, xlink:href, xml:*
        const canonical = ALLOWED_ATTRS.get(lower);
        if (!canonical || seen.has(canonical)) continue;
        const value = decodeEntities(rawValue);
        if (!safeAttrValue(lower, value)) continue;
        if (canonical === 'xmlns') continue; // written once below
        seen.add(canonical);
        attrs.push(` ${canonical}="${escapeAttr(value)}"`);
      }
      if (name === 'svg' && stack.length === 0) attrs.unshift(` xmlns="${SVG_NS}"`);

      if (VOID_ELEMENTS.has(name) || tag.selfClosing) {
        out.push(`<${name}${attrs.join('')}/>`);
        if (name === 'svg' && stack.length === 0) rootClosed = true;
      } else {
        out.push(`<${name}${attrs.join('')}>`);
        stack.push(name);
      }
      continue;
    }

    // Text (or a lone '<')
    if (dropDepth > 0 || stack.length === 0) continue;
    const parent = stack[stack.length - 1];
    if (parent !== 'text' && parent !== 'tspan' && parent !== 'title' && parent !== 'desc') continue;
    out.push(escapeHtml(decodeEntities(token)));
  }

  if (!rootSeen) return null;
  while (stack.length > 0) out.push(`</${stack.pop()}>`);
  const result = out.join('');
  // Nothing drawn at all is not a usable redraw
  if (!/<(path|rect|circle|ellipse|line|polyline|polygon|text)\b/.test(result)) return null;
  return result;
}

/** A viewBox with the crop's aspect ratio, the long side scaled to 1000 units. */
export function viewBoxFor(width: number, height: number): { width: number; height: number; viewBox: string } {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const scale = 1000 / Math.max(w, h);
  const vw = Math.max(1, Math.round(w * scale));
  const vh = Math.max(1, Math.round(h * scale));
  return { width: vw, height: vh, viewBox: `0 0 ${vw} ${vh}` };
}

export interface AccessibleSvgOptions {
  /** Short accessible name (the figure's alt text). */
  label: string;
  /** Optional longer description (plain text). */
  description?: string;
}

/**
 * Make a sanitized SVG accessible: role="img", aria-label, focusable="false", a <title>
 * (and <desc>) as the first children; existing title/desc and fixed width/height are
 * removed so the SVG scales to its container. Ids are not added (figure ids repeat
 * across pages). Returns '' when the input does not sanitize.
 */
export function accessibleSvg(svg: string, options: AccessibleSvgOptions): string {
  const clean = sanitizeSvg(svg);
  if (!clean) return '';
  const label = (options.label || '').replace(/\s+/g, ' ').trim();
  const description = (options.description || '').replace(/\s+/g, ' ').trim();
  const body = clean
    .replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/<desc>[\s\S]*?<\/desc>/g, '');
  return body.replace(/^<svg([^>]*?)(\/?)>/, (_m, attrs: string, selfClose: string) => {
    const kept = attrs.replace(/\s(?:width|height)="[^"]*"/g, '');
    // width="100%" + the viewBox: scales to the container, height follows the aspect ratio
    const a11y = ` width="100%" role="img"${label ? ` aria-label="${escapeAttr(label)}"` : ''} focusable="false"`;
    const head = `${label ? `<title>${escapeHtml(label)}</title>` : ''}${description ? `<desc>${escapeHtml(description)}</desc>` : ''}`;
    return selfClose ? `<svg${kept}${a11y}>${head}</svg>` : `<svg${kept}${a11y}>${head}`;
  });
}
