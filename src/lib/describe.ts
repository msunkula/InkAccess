/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Context-aware figure description.
 *
 * Each cropped figure is sent to the model together with the transcribed page text, in
 * which that figure's `[[FIGURE n: ...]]` marker is replaced by `>>> THIS FIGURE <<<` (and
 * the other figure markers are neutralized), so the description can use the surrounding
 * notes. The model answers with JSON `{title, description}` (enforced with a response
 * schema); the short alt text is derived locally from the title as plain words.
 *
 * Everything except `describeFigure` itself is pure and unit tested.
 */

import { generateContentWithRetry, type RequestOptions } from './gemini.ts';
import { buildFigureDescribePrompt, THIS_FIGURE_MARKER } from './prompts.ts';
import { firstSentence, plainTitle, polishAlt } from './altText.ts';

/**
 * `[[FIGURE n]]` / `[[FIGURE n: description]]`: the body ends at the first `]]` not followed by
 * another `]` (so "[0, 1]]]" keeps its bracket); single line breaks allowed, blank lines not.
 */
const FIGURE_MARKER_RE = /\[\[\s*FIGURE\s*(\d+)\b(?:[^\n]|\n(?![ \t]*\n))*?\]\](?!\])/gi;

/** Longest page context sent with a figure (characters, centered on the figure). */
export const MAX_CONTEXT_CHARS = 6000;

export interface FocusedContext {
  /** Page Markdown with this figure's marker replaced and other markers neutralized. */
  text: string;
  /** False when the page has no marker for this figure (the marker is appended at the end). */
  found: boolean;
}

/**
 * Replace the marker of figure `figureIndex` with THIS_FIGURE_MARKER and every other
 * figure marker with a neutral "[another figure]", then cut a window around the figure.
 */
export function focusFigureMarker(markdown: string, figureIndex: number, maxChars: number = MAX_CONTEXT_CHARS): FocusedContext {
  let found = false;
  let text = (markdown || '').replace(FIGURE_MARKER_RE, (_m, n: string) => {
    if (!found && Number(n) === figureIndex) {
      found = true;
      return THIS_FIGURE_MARKER;
    }
    return '[another figure]';
  });
  if (!found) text = `${text.trimEnd()}\n\n${THIS_FIGURE_MARKER}`.trim();
  return { text: windowAround(text, THIS_FIGURE_MARKER, maxChars), found };
}

/** At most `maxChars` of `text`, centered on the first occurrence of `needle`. */
export function windowAround(text: string, needle: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const at = Math.max(0, text.indexOf(needle));
  const half = Math.floor((maxChars - needle.length) / 2);
  let start = Math.max(0, at - half);
  const end = Math.min(text.length, start + maxChars);
  start = Math.max(0, end - maxChars);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export interface FigureDescription {
  title: string;
  description: string;
}

/** Remove an outer ```json fence. */
const stripFence = (s: string): string => {
  const m = /^\s*```[a-z]*\s*\n?([\s\S]*?)\n?\s*```\s*$/i.exec(s);
  return m ? m[1] : s;
};

/**
 * Make JSON with unescaped LaTeX backslashes parseable: every backslash that does not start
 * `\\`, `\"`, `\/` or `\uXXXX` is doubled (so `\frac` stays a literal backslash + "frac").
 */
export function repairJsonBackslashes(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = s[i + 1];
    if (next === '\\' || next === '"' || next === '/') {
      out += ch + next;
      i += 1;
    } else if (next === 'u' && /^[0-9a-f]{4}$/i.test(s.slice(i + 2, i + 6))) {
      out += s.slice(i, i + 6);
      i += 5;
    } else {
      out += '\\\\';
    }
  }
  return out;
}

/**
 * JSON escapes like `\f`, `\b`, `\t`, `\r` and `\n` silently eat the first letter of LaTeX
 * commands (`\frac`, `\beta`, `\theta`, `\nabla`). Descriptions are single-paragraph prose, so
 * turn such control characters back into backslash sequences.
 */
export function restoreLatexEscapes(s: string): string {
  return s
    .replace(/\f/g, '\\f')
    .replace(/\x08/g, '\\b')
    .replace(/\t(?=[a-z])/g, '\\t')
    .replace(/\r(?=[a-z])/g, '\\r')
    .replace(/\n(?=[a-z])/g, '\\n');
}

const tidy = (v: unknown): string =>
  typeof v === 'string' ? restoreLatexEscapes(v).replace(/\s+/g, ' ').trim() : '';

const pick = (obj: Record<string, unknown>, keys: string[]): string => {
  for (const k of keys) {
    const v = tidy(obj[k]);
    if (v) return v;
  }
  return '';
};

function tryParseObject(s: string): Record<string, unknown> | null {
  for (const candidate of [s, repairJsonBackslashes(s)]) {
    try {
      const v: unknown = JSON.parse(candidate);
      if (Array.isArray(v) && v[0] && typeof v[0] === 'object') return v[0] as Record<string, unknown>;
      if (v && typeof v === 'object') return v as Record<string, unknown>;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/** Pull one string field out of malformed JSON text. */
const looseField = (s: string, keys: string[]): string => {
  for (const k of keys) {
    const m = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"?`, 'i').exec(s);
    if (m) return tidy(m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  }
  return '';
};

const TITLE_KEYS = ['title', 'suggestedTitle', 'name', 'caption'];
const DESCRIPTION_KEYS = ['description', 'refinedAlt', 'desc', 'details', 'alt'];

/**
 * Robustly read `{title, description}` from a model answer: plain JSON, fenced JSON, JSON
 * with stray text around it, unescaped LaTeX backslashes, alternative field names, or (as a
 * last resort) plain prose used as the description. Returns null when nothing usable is found.
 */
export function parseFigureDescription(raw: string): FigureDescription | null {
  const text = stripFence((raw || '').trim()).trim();
  if (!text) return null;

  let obj = tryParseObject(text);
  if (!obj) {
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first >= 0 && last > first) obj = tryParseObject(text.slice(first, last + 1));
  }
  if (obj) {
    const result = { title: pick(obj, TITLE_KEYS), description: pick(obj, DESCRIPTION_KEYS) };
    return result.title || result.description ? result : null;
  }

  const loose = { title: looseField(text, TITLE_KEYS), description: looseField(text, DESCRIPTION_KEYS) };
  if (loose.title || loose.description) return loose;

  // Not JSON at all: treat prose as the description
  if (/[{}"]/.test(text.slice(0, 2))) return null;
  return { title: '', description: tidy(text) };
}

/** Short plain alt text from a title (or the description's first sentence when there is no title). */
export function altFromDescription(d: FigureDescription): string {
  return polishAlt(plainTitle(d.title)) || polishAlt(plainTitle(firstSentence(d.description)));
}

/** Split a data URL into its MIME type and base64 payload (plain base64 is treated as PNG). */
export function splitDataUrl(src: string): { mimeType: string; data: string } {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(src || '');
  return m ? { mimeType: m[1], data: m[2] } : { mimeType: 'image/png', data: src || '' };
}

/** Gemini response schema for the describe pass. */
export const DESCRIBE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    description: { type: 'STRING' },
  },
  required: ['title', 'description'],
};

export interface DescribeFigureParams {
  /** The cropped figure (data URL). */
  cropBase64: string;
  /** Markdown of the page the figure is on. */
  pageMarkdown: string;
  /** 0-based figure index (the n of `[[FIGURE n]]` / `diag-n`). */
  figureIndex: number;
  /** Optional author-provided alt text used as a hint. */
  userAlt?: string;
  signal?: AbortSignal;
  onWait?: RequestOptions['onWait'];
  /** Extra request options (tests inject fetchImpl). */
  requestOptions?: RequestOptions;
}

export interface DescribedFigure extends FigureDescription {
  alt: string;
}

/** The request body sent for one figure (exported for tests). */
export function buildDescribeRequest(params: Pick<DescribeFigureParams, 'cropBase64' | 'pageMarkdown' | 'figureIndex' | 'userAlt'>): Record<string, unknown> {
  const context = focusFigureMarker(params.pageMarkdown, params.figureIndex);
  const { mimeType, data } = splitDataUrl(params.cropBase64);
  return {
    contents: [
      {
        parts: [
          { text: buildFigureDescribePrompt(context.text, params.userAlt) },
          { inlineData: { mimeType, data } },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: DESCRIBE_RESPONSE_SCHEMA,
    },
  };
}

/** Describe one figure with its page context. Throws on request failure, abort, or an unusable answer. */
export async function describeFigure(params: DescribeFigureParams): Promise<DescribedFigure> {
  const request = buildDescribeRequest(params);
  const { text } = await generateContentWithRetry(request, {
    ...(params.requestOptions || {}),
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.onWait ? { onWait: params.onWait } : {}),
  });
  const parsed = parseFigureDescription(text);
  if (!parsed) throw new Error('The model did not return a usable figure description.');
  return { ...parsed, alt: altFromDescription(parsed) };
}

/**
 * Run `fn` over `items` with at most `limit` calls in flight; results keep input order.
 * A rejected call rejects the whole run (callers catch per item when they want isolation).
 */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}
