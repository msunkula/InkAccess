/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure helpers for the headless converter (scripts/convert.ts): command-line parsing,
 * page ranges, grouping the inputs into documents, the document title and a small
 * Node-side HTML sanitizer. No Node or DOM APIs here, so everything is unit-testable.
 */

import { IMAGE_EXTENSIONS, naturalCompare } from './inputFiles.ts';
import { plainTitle } from './altText.ts';
import type { ConversionMode, DetectionEngine, LayoutFormat, SpeedPreset } from './types.ts';

/** Models the CLI accepts; keep in sync with the availableModels list in server.ts. */
export const CLI_MODELS: readonly string[] = ['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-pro'];
export const CLI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';

export type OutputFormat = 'html' | 'md' | 'tex' | 'lms';
export const OUTPUT_FORMATS: readonly OutputFormat[] = ['html', 'md', 'tex', 'lms'];

/** Diagram detection for inline-diagrams mode; 'none' converts without figure crops. */
export type CliDetect = DetectionEngine | 'none';
export type CliMath = 'prerendered' | 'script';

/** An inclusive page range; `to` null means "to the last page". */
export interface PageRange {
  from: number;
  to: number | null;
}

export interface CliOptions {
  inputs: string[];
  outDir: string;
  model: string;
  formats: OutputFormat[];
  mode: ConversionMode;
  detect: CliDetect;
  speed: SpeedPreset;
  layout: LayoutFormat;
  math: CliMath;
  /** Custom output base name (only valid for a single document). */
  name: string | null;
  redraw: boolean;
  snapToInk: boolean;
  /** Embed the original PDF as a download link in the HTML export. */
  embedOriginal: boolean;
  /** Pages converted at the same time (1-4). */
  concurrency: number;
  /** Page ranges to convert, or null for every page. */
  pages: PageRange[] | null;
  help: boolean;
  /** Usage problems; non-empty means the run must stop with exit code 2. */
  errors: string[];
}

export const DEFAULT_CLI_OPTIONS: Omit<CliOptions, 'inputs' | 'errors'> = {
  outDir: 'out',
  model: CLI_DEFAULT_MODEL,
  formats: ['html'],
  mode: 'inline-diagrams',
  detect: 'gemini-ink',
  speed: 'quality',
  layout: 'paginated',
  math: 'prerendered',
  name: null,
  redraw: false,
  snapToInk: true,
  embedOriginal: true,
  concurrency: 2,
  pages: null,
  help: false,
};

const MODES: readonly ConversionMode[] = ['inline-diagrams', 'transcription', 'side-by-side'];
const DETECTS: readonly CliDetect[] = ['gemini-ink', 'ink-only', 'none'];
const SPEEDS: readonly SpeedPreset[] = ['turbo', 'quality'];
const LAYOUTS: readonly LayoutFormat[] = ['continuous', 'paginated'];
const MATHS: readonly CliMath[] = ['prerendered', 'script'];

/** Options that take a value, with their short aliases. */
const VALUE_FLAGS: Record<string, string> = {
  '--out': 'out', '-o': 'out',
  '--model': 'model', '-m': 'model',
  '--format': 'format', '-f': 'format',
  '--mode': 'mode',
  '--detect': 'detect',
  '--speed': 'speed',
  '--layout': 'layout',
  '--math': 'math',
  '--name': 'name',
  '--concurrency': 'concurrency', '-c': 'concurrency',
  '--pages': 'pages', '-p': 'pages',
};

/** Boolean switches. */
const BOOL_FLAGS: Record<string, (o: CliOptions) => void> = {
  '--help': o => { o.help = true; },
  '-h': o => { o.help = true; },
  '--redraw': o => { o.redraw = true; },
  '--no-snap': o => { o.snapToInk = false; },
  '--no-original': o => { o.embedOriginal = false; },
};

/** Splits a comma (or space) separated list, dropping empties. */
const listOf = (value: string): string[] => value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);

const oneOf = <T extends string>(value: string, allowed: readonly T[], flag: string, errors: string[]): T | null => {
  const v = value.trim().toLowerCase() as T;
  if (allowed.includes(v)) return v;
  errors.push(`Invalid ${flag} "${value}". Use one of: ${allowed.join(', ')}.`);
  return null;
};

/** Parses "1-3,5,8-" into ranges. Returns an error message for bad input. */
export function parsePageRanges(spec: string): { ranges: PageRange[] } | { error: string } {
  const parts = listOf(spec);
  if (parts.length === 0) return { error: 'Empty --pages list.' };
  const ranges: PageRange[] = [];
  for (const part of parts) {
    const m = /^(\d+)(?:\s*(-)\s*(\d+)?)?$/.exec(part);
    if (!m) return { error: `Invalid page range "${part}". Use e.g. 1-3,5 or 4-.` };
    const from = Number(m[1]);
    const to = m[2] ? (m[3] ? Number(m[3]) : null) : from;
    if (from < 1 || (to !== null && to < from)) return { error: `Invalid page range "${part}".` };
    ranges.push({ from, to });
  }
  return { ranges };
}

/** Page numbers (1-based, sorted, unique) selected by `ranges` out of `total` pages. */
export function resolvePages(ranges: PageRange[] | null, total: number): number[] {
  const all = Array.from({ length: Math.max(0, total) }, (_, i) => i + 1);
  if (!ranges) return all;
  return all.filter(n => ranges.some(r => n >= r.from && (r.to === null || n <= r.to)));
}

/** Parses the converter's argv (without the node/script entries). Never throws. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const o: CliOptions = { ...DEFAULT_CLI_OPTIONS, formats: [...DEFAULT_CLI_OPTIONS.formats], inputs: [], errors: [] };
  let onlyInputs = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (onlyInputs) {
      o.inputs.push(arg);
      continue;
    }
    if (arg === '--') {
      onlyInputs = true;
      continue;
    }
    if (!arg.startsWith('-') || arg === '-') {
      o.inputs.push(arg);
      continue;
    }

    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;

    if (BOOL_FLAGS[flag]) {
      if (eq > 0) o.errors.push(`${flag} does not take a value.`);
      else BOOL_FLAGS[flag](o);
      continue;
    }

    const key = VALUE_FLAGS[flag];
    if (!key) {
      o.errors.push(`Unknown option ${flag}.`);
      continue;
    }

    let value: string;
    if (eq > 0) {
      value = arg.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith('-') && next !== '-')) {
        o.errors.push(`${flag} needs a value.`);
        continue;
      }
      value = next;
      i++;
    }
    if (!value.trim()) {
      o.errors.push(`${flag} needs a value.`);
      continue;
    }

    switch (key) {
      case 'out':
        o.outDir = value;
        break;
      case 'model': {
        const model = value.trim();
        if (CLI_MODELS.includes(model)) o.model = model;
        else o.errors.push(`Unknown model "${model}". Use one of: ${CLI_MODELS.join(', ')}.`);
        break;
      }
      case 'format': {
        const items = listOf(value.toLowerCase()).map(f => (f === 'markdown' ? 'md' : f === 'latex' ? 'tex' : f));
        const formats: OutputFormat[] = [];
        for (const f of items) {
          if (f === 'all') formats.push(...OUTPUT_FORMATS);
          else if ((OUTPUT_FORMATS as readonly string[]).includes(f)) formats.push(f as OutputFormat);
          else o.errors.push(`Invalid format "${f}". Use any of: ${OUTPUT_FORMATS.join(', ')} (or all).`);
        }
        if (formats.length > 0) o.formats = OUTPUT_FORMATS.filter(f => formats.includes(f));
        break;
      }
      case 'mode': {
        const v = oneOf(value, MODES, '--mode', o.errors);
        if (v) o.mode = v;
        break;
      }
      case 'detect': {
        const v = oneOf(value, DETECTS, '--detect', o.errors);
        if (v) o.detect = v;
        break;
      }
      case 'speed': {
        const v = oneOf(value, SPEEDS, '--speed', o.errors);
        if (v) o.speed = v;
        break;
      }
      case 'layout': {
        const v = oneOf(value, LAYOUTS, '--layout', o.errors);
        if (v) o.layout = v;
        break;
      }
      case 'math': {
        const v = oneOf(value, MATHS, '--math', o.errors);
        if (v) o.math = v;
        break;
      }
      case 'name':
        o.name = value.trim();
        break;
      case 'concurrency': {
        const n = Number(value);
        if (Number.isInteger(n) && n >= 1 && n <= 4) o.concurrency = n;
        else o.errors.push(`--concurrency must be a whole number from 1 to 4 (got "${value}").`);
        break;
      }
      case 'pages': {
        const parsed = parsePageRanges(value);
        if ('error' in parsed) o.errors.push(parsed.error);
        else o.pages = parsed.ranges;
        break;
      }
    }
  }

  if (!o.help && o.inputs.length === 0) o.errors.push('No input files. Pass a PDF or one or more images.');
  return o;
}

export type CliInputKind = 'pdf' | 'image';

/** One output document: a PDF, or a set of images that become its pages. */
export interface ConvertJob {
  kind: CliInputKind;
  /** Input paths in page order. */
  files: string[];
  /** File name used for the output name and the embedded original (e.g. "notes.pdf"). */
  originalName: string;
}

const baseNameOf = (p: string): string => p.split(/[\\/]/).pop() || p;

/** 'pdf', 'image' or null (unsupported) from the file extension. */
export function classifyPath(p: string): CliInputKind | null {
  const m = /\.([a-z0-9]+)$/i.exec(baseNameOf(p));
  const ext = m ? m[1].toLowerCase() : '';
  if (ext === 'pdf') return 'pdf';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  return null;
}

/**
 * Groups the inputs into documents: each PDF is its own document, and all images
 * together form one document (pages sorted by name, like the app's upload).
 * Unsupported files are reported in `errors`; a custom name needs exactly one document.
 */
export function planJobs(inputs: readonly string[], name: string | null = null): { jobs: ConvertJob[]; errors: string[] } {
  const errors: string[] = [];
  const pdfs: string[] = [];
  const images: string[] = [];
  for (const input of inputs) {
    const kind = classifyPath(input);
    if (kind === 'pdf') pdfs.push(input);
    else if (kind === 'image') images.push(input);
    else errors.push(`Unsupported input "${input}". Use a PDF or PNG, JPEG, WebP, GIF or BMP images.`);
  }
  const jobs: ConvertJob[] = pdfs.map(p => ({ kind: 'pdf' as const, files: [p], originalName: baseNameOf(p) }));
  if (images.length > 0) {
    const sorted = [...images].sort((a, b) => naturalCompare(baseNameOf(a), baseNameOf(b)));
    jobs.push({ kind: 'image', files: sorted, originalName: baseNameOf(sorted[0]) });
  }
  if (name && jobs.length > 1) errors.push('--name can only be used when the inputs make a single document.');
  return { jobs, errors };
}

/**
 * Plain-text document title from the first page's Markdown: the first heading or text
 * line, with Markdown stripped and math read as words (so <title> and <h1> stay readable).
 */
export function titleFromMarkdown(markdown: string | undefined, fallback = 'Untitled Document'): string {
  const lines = (markdown || '').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^\[\[[^\]]*\]\]$/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line) || /^\|?\s*:?-{2,}/.test(line)) continue;
    const text = plainTitle(
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s*/, '')
        .replace(/^([-*+]|\d+[.)])\s+/, '')
        .replace(/\[\[[^\]]*\]\]/g, ' ')
        .replace(/\|/g, ' ')
    );
    if (!text) continue;
    return text.length > 100 ? `${text.slice(0, 100).trimEnd()}...` : text;
  }
  return fallback;
}

/**
 * Conservative sanitizer for Node, where DOMPurify has no DOM. Page HTML is produced by
 * our own Markdown builder (model text is escaped there), so this is defence in depth:
 * it removes script-capable elements, event handlers and javascript:/vbscript: URLs.
 */
export function nodeSanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return String(html)
    .replace(/<(script|style|iframe|object|embed|form|textarea|select|button|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed|form|input|textarea|select|button|base|meta|link|template|noscript)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src|xlink:href|action|formaction)\s*=\s*("\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|(?:javascript|vbscript):[^\s>]*)/gi, '')
    .replace(/\ssrcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

/** File-system-safe version of an output base name. */
export function safeFileBase(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'Accessible_Document';
}

export function usageText(): string {
  return [
    'Usage: npm run convert -- <input.pdf | images...> [options]',
    '',
    'Converts handwritten notes (a PDF, or images as pages) to accessible documents.',
    'Each PDF becomes its own document; all images together become one document.',
    'Needs GEMINI_API_KEY in the environment or in .env.',
    '',
    'Options:',
    '  -o, --out <dir>          Output folder (default: out)',
    `  -m, --model <id>         ${CLI_MODELS.join(' | ')} (default: ${CLI_DEFAULT_MODEL})`,
    '  -f, --format <list>      Comma list of html, md, tex, lms, or all (default: html)',
    '      --mode <mode>        inline-diagrams | transcription | side-by-side (default: inline-diagrams)',
    '      --detect <engine>    gemini-ink | ink-only | none (default: gemini-ink; inline-diagrams only)',
    '      --speed <preset>     turbo | quality (default: quality)',
    '      --layout <layout>    paginated | continuous (default: paginated)',
    '      --math <mode>        prerendered (offline SVG) | script (MathJax CDN) (default: prerendered)',
    '  -p, --pages <ranges>     Pages to convert, e.g. 1-3,5 or 4- (default: all)',
    '  -c, --concurrency <n>    Pages converted at once, 1-4 (default: 2)',
    '      --name <base>        Output file base name (single document only)',
    '      --redraw             Also redraw each figure as SVG',
    '      --no-snap            Do not fit figure boxes to the ink',
    '      --no-original        Do not embed the original PDF in the HTML',
    '  -h, --help               Show this help',
    '',
    'Exit codes: 0 = all pages converted, 1 = some pages or documents failed, 2 = usage error.',
  ].join('\n');
}
