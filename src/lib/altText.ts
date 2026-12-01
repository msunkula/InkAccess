/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Plain-words alt text for figures.
 *
 * Alt text is read aloud by screen readers, which handle raw LaTeX badly
 * ("backslash frac open brace ..."). These helpers turn common LaTeX into
 * words, build a short alt from a figure title, and flag alt text that is
 * likely to be a poor experience (math, long quotes, references to the text
 * around the figure, excessive length).
 *
 * Pure string code: safe to import from Node tests.
 */

/** Target alt length; longer detail belongs in the figure description. */
export const ALT_TARGET_LENGTH = 125;
/** Above this, alt text is flagged as too long. */
export const ALT_MAX_LENGTH = 150;

const GREEK: Record<string, string> = {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon', varepsilon: 'epsilon',
  zeta: 'zeta', eta: 'eta', theta: 'theta', vartheta: 'theta', iota: 'iota', kappa: 'kappa', lambda: 'lambda',
  mu: 'mu', nu: 'nu', xi: 'xi', omicron: 'omicron', pi: 'pi', varpi: 'pi', rho: 'rho', varrho: 'rho',
  sigma: 'sigma', varsigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'phi', varphi: 'phi', chi: 'chi',
  psi: 'psi', omega: 'omega',
  Gamma: 'capital gamma', Delta: 'capital delta', Theta: 'capital theta', Lambda: 'capital lambda',
  Xi: 'capital xi', Pi: 'capital pi', Sigma: 'capital sigma', Upsilon: 'capital upsilon', Phi: 'capital phi',
  Psi: 'capital psi', Omega: 'capital omega',
};

/** Commands that read as a fixed phrase. */
const SYMBOLS: Record<string, string> = {
  le: 'is less than or equal to', leq: 'is less than or equal to', leqslant: 'is less than or equal to',
  ge: 'is greater than or equal to', geq: 'is greater than or equal to', geqslant: 'is greater than or equal to',
  ne: 'is not equal to', neq: 'is not equal to', approx: 'is approximately', sim: 'is similar to',
  equiv: 'is equivalent to', cong: 'is congruent to', propto: 'is proportional to',
  lt: 'is less than', gt: 'is greater than', ll: 'is much less than', gg: 'is much greater than',
  infty: 'infinity', to: 'to', rightarrow: 'to', longrightarrow: 'to', mapsto: 'maps to', leftarrow: 'from',
  Rightarrow: 'implies', implies: 'implies', Longrightarrow: 'implies', Leftarrow: 'is implied by',
  iff: 'if and only if', Leftrightarrow: 'if and only if', leftrightarrow: 'if and only if',
  in: 'in', notin: 'not in', ni: 'contains', subset: 'is a subset of', subseteq: 'is a subset of',
  supset: 'is a superset of', supseteq: 'is a superset of', cup: 'union', cap: 'intersection',
  setminus: 'minus', emptyset: 'the empty set', varnothing: 'the empty set',
  forall: 'for all', exists: 'there exists', nexists: 'there does not exist', neg: 'not', lnot: 'not',
  land: 'and', wedge: 'and', lor: 'or', vee: 'or',
  cdot: 'times', times: 'times', div: 'divided by', pm: 'plus or minus', mp: 'minus or plus', ast: 'times',
  circ: 'composed with', partial: 'partial', nabla: 'nabla', degree: 'degrees',
  ldots: 'dots', cdots: 'dots', dots: 'dots', vdots: 'dots', ddots: 'dots',
  angle: 'angle', triangle: 'triangle', perp: 'is perpendicular to', parallel: 'is parallel to',
  prime: 'prime', ell: 'l', hbar: 'h bar', mid: 'such that', colon: ':', Vert: 'norm', vert: 'such that',
};

/** Named functions; read as words. */
const FUNCTIONS: Record<string, string> = {
  sin: 'sine', cos: 'cosine', tan: 'tangent', cot: 'cotangent', sec: 'secant', csc: 'cosecant',
  arcsin: 'arcsine', arccos: 'arccosine', arctan: 'arctangent', sinh: 'hyperbolic sine',
  cosh: 'hyperbolic cosine', tanh: 'hyperbolic tangent', log: 'log', ln: 'natural log', exp: 'exp',
  det: 'determinant', dim: 'dimension', ker: 'kernel', deg: 'degree', gcd: 'gcd', arg: 'arg',
};

/** Large operators whose sub/superscripts read as "from ... to ...". */
const BIG_OPS: Record<string, string> = {
  int: 'the integral', iint: 'the double integral', iiint: 'the triple integral', oint: 'the contour integral',
  sum: 'the sum', prod: 'the product', bigcup: 'the union', bigcap: 'the intersection',
};

/** Limit-like operators whose subscript reads as "as ...". */
const LIMIT_OPS: Record<string, string> = {
  lim: 'the limit', limsup: 'the limit superior', liminf: 'the limit inferior',
  sup: 'the supremum', inf: 'the infimum', max: 'the maximum', min: 'the minimum',
};

const BLACKBOARD: Record<string, string> = {
  R: 'the real numbers', N: 'the natural numbers', Z: 'the integers', Q: 'the rational numbers',
  C: 'the complex numbers',
};

/** Commands that only change style; their argument is read as is. */
const STYLE_COMMANDS = new Set([
  'text', 'textrm', 'textit', 'textbf', 'mathrm', 'mathit', 'mathbf', 'mathsf', 'mathtt', 'boldsymbol',
  'bm', 'operatorname', 'mathcal', 'mathscr', 'mathfrak', 'emph', 'underline', 'textnormal',
]);

/** Accents: `{x}` is the spoken argument. */
const ACCENTS: Record<string, string> = {
  bar: '{x} bar', overline: '{x} bar', hat: '{x} hat', widehat: '{x} hat', tilde: '{x} tilde',
  widetilde: '{x} tilde', dot: '{x} dot', ddot: '{x} double dot', vec: 'vector {x}', overrightarrow: 'vector {x}',
};

/** Commands that produce nothing (spacing, sizing, delimiters handled separately). */
const SILENT_COMMANDS = new Set([
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'displaystyle',
  'textstyle', 'limits', 'nolimits', 'quad', 'qquad', 'label', 'nonumber', 'notag', 'begin', 'end',
]);

const CHAR_WORDS: Record<string, string> = {
  '=': 'equals', '<': 'is less than', '>': 'is greater than', '+': 'plus', '-': 'minus',
  '*': 'times', '/': 'over', '!': 'factorial', "'": 'prime', '|': 'such that',
};

interface Cursor {
  s: string;
  i: number;
}

const isLetter = (ch: string | undefined): boolean => !!ch && /[A-Za-z]/.test(ch);

function skipSpaces(c: Cursor): void {
  while (c.i < c.s.length && /\s/.test(c.s[c.i])) c.i += 1;
}

/** Read a balanced `{...}` group starting at `{`; returns the inner source. */
function readBraced(c: Cursor): string {
  let depth = 0;
  const start = c.i + 1;
  for (; c.i < c.s.length; c.i += 1) {
    const ch = c.s[c.i];
    if (ch === '\\') {
      c.i += 1; // skip the escaped character
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        c.i += 1;
        return c.s.slice(start, c.i - 1);
      }
    }
  }
  return c.s.slice(start); // unbalanced: take the rest
}

/** Read a command name after a backslash (letters, or a single other character). */
function readCommandName(c: Cursor): string {
  c.i += 1; // the backslash
  if (isLetter(c.s[c.i])) {
    const start = c.i;
    while (isLetter(c.s[c.i])) c.i += 1;
    return c.s.slice(start, c.i);
  }
  const ch = c.s[c.i] ?? '';
  c.i += 1;
  return ch;
}

/** The source of the next argument: a braced group, a command, or one character. */
function readArgument(c: Cursor): string {
  skipSpaces(c);
  const ch = c.s[c.i];
  if (ch === undefined) return '';
  if (ch === '{') return readBraced(c);
  if (ch === '\\') {
    const start = c.i;
    readCommandName(c);
    return c.s.slice(start, c.i);
  }
  c.i += 1;
  return ch;
}

/** Read an optional `[...]` argument (e.g. the index of \sqrt[3]{x}). */
function readOptional(c: Cursor): string | null {
  skipSpaces(c);
  if (c.s[c.i] !== '[') return null;
  const end = c.s.indexOf(']', c.i);
  if (end < 0) return null;
  const inner = c.s.slice(c.i + 1, end);
  c.i = end + 1;
  return inner;
}

/** Collect `_x` / `^y` attached to a large operator (either order). */
function readLimits(c: Cursor): { lower: string | null; upper: string | null } {
  let lower: string | null = null;
  let upper: string | null = null;
  for (let k = 0; k < 2; k += 1) {
    skipSpaces(c);
    if (c.s.startsWith('\\limits', c.i)) c.i += '\\limits'.length;
    skipSpaces(c);
    const ch = c.s[c.i];
    if (ch === '_' && lower === null) {
      c.i += 1;
      lower = readArgument(c);
    } else if (ch === '^' && upper === null) {
      c.i += 1;
      upper = readArgument(c);
    } else break;
  }
  return { lower, upper };
}

const ordinal = (n: string): string => {
  const t = n.trim();
  if (t === '2') return 'square';
  if (t === '3') return 'cube';
  if (/^\d+$/.test(t)) {
    const v = Number(t);
    const suffix = v % 100 >= 11 && v % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[v % 10] || 'th';
    return `${t}${suffix}`;
  }
  return `${speak(t, false)}th`;
};

function speakPower(arg: string, inLimit: boolean): string {
  const t = arg.trim();
  if (t === '2') return 'squared';
  if (t === '3') return 'cubed';
  if (t === "'" || t === '\\prime') return 'prime';
  if (t === "''" || t === '\\prime\\prime') return 'double prime';
  return `to the power ${speak(t, inLimit)}`;
}

/** Convert a LaTeX source string to a list of spoken fragments. */
function speakParts(src: string, inLimit: boolean): string[] {
  const out: string[] = [];
  const c: Cursor = { s: src, i: 0 };
  while (c.i < c.s.length) {
    const ch = c.s[c.i];

    if (/\s/.test(ch)) {
      c.i += 1;
      continue;
    }

    if (ch === '\\') {
      const name = readCommandName(c);
      if (name === ',' || name === ';' || name === ':' || name === '!' || name === ' ' || name === '{' || name === '}') continue;
      if (name === '\\') {
        out.push(',');
        continue;
      }
      if (name === '|') {
        out.push('norm');
        continue;
      }
      if (name === '%' || name === '#' || name === '&' || name === '_' || name === '$') {
        out.push(name === '%' ? 'percent' : name === '&' ? 'and' : name);
        continue;
      }
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
        const num = speak(readArgument(c), inLimit);
        const den = speak(readArgument(c), inLimit);
        out.push(`${num} over ${den}`);
        continue;
      }
      if (name === 'binom' || name === 'dbinom') {
        const n = speak(readArgument(c), inLimit);
        const k = speak(readArgument(c), inLimit);
        out.push(`${n} choose ${k}`);
        continue;
      }
      if (name === 'sqrt') {
        const index = readOptional(c);
        const body = speak(readArgument(c), inLimit);
        out.push(index ? `the ${ordinal(index)} root of ${body}` : `the square root of ${body}`);
        continue;
      }
      if (name === 'mathbb') {
        const arg = readArgument(c).trim();
        out.push(BLACKBOARD[arg] || speak(arg, inLimit));
        continue;
      }
      if (ACCENTS[name]) {
        const arg = speak(readArgument(c), inLimit);
        out.push(ACCENTS[name].replace('{x}', arg));
        continue;
      }
      if (STYLE_COMMANDS.has(name)) {
        const arg = readArgument(c);
        out.push(name.startsWith('text') ? arg.replace(/[{}]/g, '').trim() : speak(arg, inLimit));
        continue;
      }
      if (SILENT_COMMANDS.has(name)) {
        if (name === 'begin' || name === 'end') readArgument(c); // environment name
        if ((name === 'left' || name === 'right') && c.s[c.i] === '.') c.i += 1;
        continue;
      }
      if (BIG_OPS[name]) {
        const { lower, upper } = readLimits(c);
        let phrase = BIG_OPS[name];
        if (lower !== null) phrase += ` from ${speak(lower, inLimit)}`;
        if (upper !== null) phrase += ` to ${speak(upper, inLimit)}`;
        out.push(lower !== null || upper !== null ? `${phrase} of` : phrase);
        continue;
      }
      if (LIMIT_OPS[name]) {
        const { lower } = readLimits(c);
        out.push(lower !== null ? `${LIMIT_OPS[name]} as ${speak(lower, true)} of` : LIMIT_OPS[name]);
        continue;
      }
      if (name === 'to' || name === 'rightarrow') {
        out.push(inLimit ? 'approaches' : 'to');
        continue;
      }
      if (GREEK[name]) {
        out.push(GREEK[name]);
        continue;
      }
      if (SYMBOLS[name]) {
        out.push(SYMBOLS[name]);
        continue;
      }
      if (FUNCTIONS[name]) {
        out.push(FUNCTIONS[name]);
        continue;
      }
      // Unknown command: fall back to its name
      if (name) out.push(name);
      continue;
    }

    if (ch === '^') {
      c.i += 1;
      out.push(speakPower(readArgument(c), inLimit));
      continue;
    }
    if (ch === '_') {
      c.i += 1;
      out.push(`sub ${speak(readArgument(c), inLimit)}`);
      continue;
    }
    if (ch === '{') {
      out.push(speak(readBraced(c), inLimit));
      continue;
    }
    if (ch === '}' || ch === '&' || ch === '~' || ch === '$') {
      c.i += 1;
      continue;
    }
    if (ch === "'" && c.s[c.i + 1] === "'") {
      c.i += 2;
      out.push('double prime');
      continue;
    }
    if (CHAR_WORDS[ch]) {
      c.i += 1;
      // A leading minus reads as "negative"
      out.push(ch === '-' && out.length === 0 ? 'negative' : CHAR_WORDS[ch]);
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const m = /^[0-9]+(?:\.[0-9]+)?/.exec(c.s.slice(c.i))!;
      out.push(m[0]);
      c.i += m[0].length;
      continue;
    }
    if (isLetter(ch)) {
      const m = /^[A-Za-z]+/.exec(c.s.slice(c.i))!;
      out.push(m[0]);
      c.i += m[0].length;
      continue;
    }
    // Other punctuation (parentheses, commas, ...) is kept as is
    out.push(ch);
    c.i += 1;
  }
  return out;
}

/** Join spoken fragments and tidy spacing around punctuation. */
function joinParts(parts: string[]): string {
  return parts
    .filter((p) => p !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .replace(/([([])\s+/g, '$1')
    .replace(/([A-Za-z0-9])\s+\(/g, '$1(')
    .trim();
}

function speak(src: string, inLimit: boolean): string {
  return joinParts(speakParts(src, inLimit));
}

/** Pairs of bars `|x|` read as "the absolute value of x". */
const ABS_RE = /(?:\\left)?\|([^|]{1,60}?)(?:\\right)?\|/g;

/**
 * Turn common LaTeX into words for screen readers, e.g.
 * `\frac{a}{b}` -> "a over b", `x^2` -> "x squared", `a_i` -> "a sub i",
 * `\int_0^1` -> "the integral from 0 to 1 of", `\mathbb{R}` -> "the real numbers".
 * Unknown commands are read as their names; whitespace is collapsed.
 */
export function mathToSpeech(latex: string): string {
  if (!latex) return '';
  const prepared = latex
    .replace(/\\\|/g, ' \\Vert ')
    .replace(/\\mid(?![A-Za-z])/g, ' \\mid ')
    .replace(ABS_RE, (_m, inner: string) => ` \\text{the absolute value of} {${inner}} `);
  return speak(prepared, false);
}

/** Math spans in prose: \( \), \[ \], $$ $$ and $ $. */
const MATH_SPAN_RE = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;

/** Strip light Markdown (bold/italic/code markers) from a short string. */
const stripMarkdown = (s: string): string => s.replace(/\*\*|__|`/g, '').replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$|[.,;:!?])/g, '$1$2');

/** A title (which may contain math) as plain spoken words. */
export function plainTitle(title: string): string {
  if (!title) return '';
  const words = title.replace(MATH_SPAN_RE, (_m, a?: string, b?: string, c?: string, d?: string) =>
    ` ${mathToSpeech(a ?? b ?? c ?? d ?? '')} `);
  return stripMarkdown(words).replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').trim();
}

/**
 * Tidy alt text: collapse whitespace, drop wrapping quotes, capitalize, end with a period
 * and cap the length at a word boundary (`max` characters, period included).
 */
export function polishAlt(text: string, max: number = ALT_TARGET_LENGTH): string {
  let t = (text || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim();
  if (!t) return '';
  if (t.length > max) {
    const cut = t.slice(0, Math.max(1, max - 1));
    const lastSpace = cut.lastIndexOf(' ');
    t = (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:\-\u2013\u2014]+$/, '');
  }
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?]$/.test(t)) t = `${t.replace(/[,;:]+$/, '')}.`;
  return t;
}

/** First sentence of a description (used as a fallback alt). */
export function firstSentence(text: string): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  const m = /^(.+?[.!?])(?=\s+[A-Z(\\]|$)/.exec(t);
  return m ? m[1] : t;
}

/** True when alt text still contains LaTeX or math delimiters. */
export function altHasMath(alt: string): boolean {
  return /\\[A-Za-z()[\]]|\$|\^\{|_\{/.test(alt || '');
}

const QUOTE_RE = /["\u201c]([^"\u201d]+)["\u201d]/g;
const CONTEXT_REF_RE = /\b(?:the\s+)?(?:text|writing|notes?|paragraph|equation|words?)\s+(?:beside|next to|to the (?:left|right) of|above|below|around)\b/i;

/**
 * A short reason why this alt text is likely a poor experience, or null when it looks fine.
 * Empty alt is not reported here (see review.ts "alt-missing").
 */
export function altTextIssue(alt: string): string | null {
  const t = (alt || '').trim();
  if (!t) return null;
  if (altHasMath(t)) return 'Alt text contains LaTeX or math symbols; screen readers read these poorly. Use plain words.';
  if (CONTEXT_REF_RE.test(t)) return 'Alt text refers to the text around the figure; describe the figure itself.';
  for (const m of t.matchAll(QUOTE_RE)) {
    if (m[1].trim().split(/\s+/).length > 12) return 'Alt text quotes a long passage; move it to the notes.';
  }
  if (t.length > ALT_MAX_LENGTH) {
    return `Alt text is long (${t.length} characters); keep it under about ${ALT_TARGET_LENGTH} and put details in the description.`;
  }
  return null;
}
