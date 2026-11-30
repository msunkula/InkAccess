/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Detection of degenerate "looping" model output, where the same chunk of text
 * (a phrase, a table row, a block of lines) is emitted over and over until the
 * token limit is hit. Pure string functions; no DOM or framework dependencies.
 */

export interface RepetitionMatch {
  /** Index in the text where the repeated run begins. */
  start: number;
  /** Length in characters of one repeating unit (measured at the start of the run). */
  unitLength: number;
  /** How many times the unit repeats (may be fractional for the character scan). */
  repeats: number;
  kind: 'chars' | 'lines';
}

export interface RepetitionOptions {
  /** Only the last `window` characters are scanned. */
  window?: number;
  /** Longest character period considered by the character scan. */
  maxPeriod?: number;
  /** Minimum total length of the repeated run, in characters. */
  minSpan?: number;
  /** Repeats required for long units (period >= shortUnit). */
  minRepeats?: number;
  /** Repeats required for short units (period < shortUnit). */
  minRepeatsShortUnit?: number;
  /** Periods below this count as "short units". */
  shortUnit?: number;
  /** Longest block of lines considered by the line scan. */
  maxLineBlock?: number;
}

const DEFAULTS: Required<RepetitionOptions> = {
  window: 8000,
  maxPeriod: 400,
  minSpan: 400,
  minRepeats: 4,
  minRepeatsShortUnit: 8,
  shortUnit: 50,
  maxLineBlock: 20,
};

/**
 * Character scan: find the smallest period p such that the tail of the text is
 * periodic with period p for long enough. For each p we count how far back
 * text[j] === text[j - p] keeps holding from the end of the string.
 */
function detectCharPeriod(text: string, o: Required<RepetitionOptions>): RepetitionMatch | null {
  const offset = Math.max(0, text.length - o.window);
  const s = text.slice(offset);
  const n = s.length;
  if (n < o.minSpan) return null;

  const maxP = Math.min(o.maxPeriod, Math.floor(n / 2));
  for (let p = 1; p <= maxP; p++) {
    let k = 0;
    while (k < n - p && s.charCodeAt(n - 1 - k) === s.charCodeAt(n - 1 - k - p)) k++;
    const span = k + p;
    const repeats = span / p;
    const needed = p < o.shortUnit ? o.minRepeatsShortUnit : o.minRepeats;
    if (span >= o.minSpan && repeats >= needed) {
      // Pure whitespace runs (e.g. long indentation) are not a loop worth trimming.
      const unit = s.slice(n - p, n);
      if (!unit.trim()) continue;
      return { start: offset + n - span, unitLength: p, repeats, kind: 'chars' };
    }
  }
  return null;
}

interface LineInfo {
  key: string;
  start: number;
  end: number; // exclusive, includes the trailing newline when present
}

function splitLines(text: string, offset: number): LineInfo[] {
  const lines: LineInfo[] = [];
  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl === -1 ? text.length : nl + 1;
    const raw = text.slice(pos, nl === -1 ? text.length : nl);
    const key = raw.replace(/\s+/g, ' ').trim();
    if (key) lines.push({ key, start: offset + pos, end: offset + end });
    if (nl === -1) break;
    pos = nl + 1;
  }
  return lines;
}

/**
 * Line scan: tolerant of whitespace differences. Looks for a block of q
 * non-empty lines that repeats back-to-back at the end of the text.
 */
function detectLineBlock(text: string, o: Required<RepetitionOptions>): RepetitionMatch | null {
  const offset = Math.max(0, text.length - o.window);
  const tail = text.slice(offset);
  // Drop a possibly partial first line of the window.
  const firstNl = offset > 0 ? tail.indexOf('\n') : -1;
  const startAt = firstNl >= 0 ? firstNl + 1 : 0;
  const lines = splitLines(tail.slice(startAt), offset + startAt);
  // The last line may still be streaming; ignore it unless the text ends with a newline.
  if (lines.length && !/\n\s*$/.test(text)) lines.pop();
  const L = lines.length;

  for (let q = 1; q <= Math.min(o.maxLineBlock, Math.floor(L / 2)); q++) {
    let reps = 1;
    while ((reps + 1) * q <= L) {
      let same = true;
      for (let t = 0; t < q; t++) {
        if (lines[L - 1 - t].key !== lines[L - 1 - t - reps * q].key) {
          same = false;
          break;
        }
      }
      if (!same) break;
      reps++;
    }
    const needed = q === 1 ? 8 : 5;
    if (reps >= needed) {
      const first = lines[L - reps * q];
      const unitEnd = lines[L - reps * q + q - 1].end;
      const last = lines[L - 1];
      if (last.end - first.start >= 120) {
        return { start: first.start, unitLength: unitEnd - first.start, repeats: reps, kind: 'lines' };
      }
    }
  }
  return null;
}

/** Find a degenerate repetition at the end of `text`, or null when the text looks healthy. */
export function detectRepetition(text: string, options: RepetitionOptions = {}): RepetitionMatch | null {
  if (!text) return null;
  const o = { ...DEFAULTS, ...options };
  return detectCharPeriod(text, o) ?? detectLineBlock(text, o);
}

/** True when the text ends in a long run of the same phrase, row or block of lines. */
export function isLooping(text: string, options: RepetitionOptions = {}): boolean {
  return detectRepetition(text, options) !== null;
}

/**
 * Remove a trailing repetition loop, keeping the first occurrence of the repeated
 * unit. Returns the input unchanged when no loop is found.
 */
export function trimRepetition(text: string, options: RepetitionOptions = {}): string {
  const match = detectRepetition(text, options);
  if (!match) return text;
  return text.slice(0, match.start + match.unitLength).trimEnd();
}
