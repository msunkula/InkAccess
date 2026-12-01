/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Headless converter: turns a PDF (or images) of handwritten notes into accessible
 * HTML / Markdown / LaTeX / LMS files without the browser UI, reusing the app's
 * conversion pipeline and exporters.
 *
 *   npm run convert -- notes.pdf --out out --format html,md,tex
 *
 * How the browser-only pieces are provided in Node:
 * - Gemini: the pipeline posts to the app's /api/gemini/* routes with fetch; a fetch shim
 *   answers those URLs by calling the @google/genai SDK directly with GEMINI_API_KEY.
 * - Canvas / Image: @napi-rs/canvas backs document.createElement('canvas') and a small
 *   Image class, so image compression, cropping and ink analysis run unchanged.
 * - PDF pages: rasterized with the pdfjs-dist legacy build (Node-compatible).
 * - Sanitizing: DOMPurify needs a DOM, so exports use nodeSanitizeHtml (cliArgs.ts).
 */

import 'dotenv/config';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { GoogleGenAI } from '@google/genai';

import {
  parseCliArgs,
  planJobs,
  resolvePages,
  titleFromMarkdown,
  nodeSanitizeHtml,
  safeFileBase,
  usageText,
  type CliOptions,
  type ConvertJob,
} from '../src/lib/cliArgs.ts';
import { setDefaultModel, extractRetryDelaySeconds, isAbortError, isDailyQuotaText, type RequestOptions } from '../src/lib/gemini.ts';
import { convertPage } from '../src/lib/pipeline.ts';
import { detectPageDiagrams } from '../src/lib/detection.ts';
import { buildExportHtml, deriveBaseFileName } from '../src/lib/export.ts';
import { buildMarkdownExport, type ExportFile } from '../src/lib/exportMarkdown.ts';
import { buildLatexExport } from '../src/lib/exportLatex.ts';
import { buildLmsSnippet } from '../src/lib/exportLms.ts';
import { dataUrlToBytes } from '../src/lib/zip.ts';
import type { ManualSelection, PagePreview, PageResult, StylingOptions } from '../src/lib/types.ts';

/** Longest side of a rasterized PDF page, in pixels. */
const PDF_TARGET_LONG_SIDE = 2000;
/** Largest side kept for image inputs (same limit as the app's image upload). */
const IMAGE_MAX_SIDE = 2400;

/** Export styling (the app's default look). */
const CLI_STYLING: StylingOptions = {
  primaryColor: '#2563eb',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  contentMaxWidth: '850px',
  lineHeight: '1.7',
  fontSize: '17px',
};

const log = (msg: string) => process.stderr.write(`${msg}\n`);

// ---------------------------------------------------------------------------
// Canvas / Image polyfills (browser APIs used by src/lib/images.ts)
// ---------------------------------------------------------------------------

const dataUrlToBuffer = (src: string): Buffer => {
  const comma = src.indexOf(',');
  if (!src.startsWith('data:') || comma < 0) throw new Error('Only data: URLs can be loaded in the CLI.');
  const meta = src.slice(5, comma);
  const payload = src.slice(comma + 1);
  return /;base64$/i.test(meta) ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
};

/** Minimal HTMLImageElement: decodes a data URL and fires onload / onerror asynchronously. */
class NodeImage {
  onload: ((ev?: unknown) => void) | null = null;
  onerror: ((err?: unknown) => void) | null = null;
  width = 0;
  height = 0;
  naturalWidth = 0;
  naturalHeight = 0;
  complete = false;
  crossOrigin: string | null = null;
  decoded: any = null;
  source = '';

  get src(): string {
    return this.source;
  }

  set src(value: string) {
    this.source = String(value);
    this.complete = false;
    // Always async, so callers may attach onload before or after setting src
    Promise.resolve()
      .then(() => loadImage(dataUrlToBuffer(this.source)))
      .then(img => {
        this.decoded = img;
        this.width = this.naturalWidth = img.width;
        this.height = this.naturalHeight = img.height;
        this.complete = true;
        this.onload?.({ type: 'load' });
      })
      .catch(err => {
        this.complete = true;
        if (this.onerror) this.onerror(err);
        else log(`  Could not decode an image: ${err instanceof Error ? err.message : String(err)}`);
      });
  }

  decode(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.complete && this.decoded) return resolve();
      const prevLoad = this.onload;
      const prevError = this.onerror;
      this.onload = ev => { prevLoad?.(ev); resolve(); };
      this.onerror = err => { prevError?.(err); reject(err); };
    });
  }
}

const installCanvasPolyfills = () => {
  const g = globalThis as any;
  // drawImage must receive the decoded native image, not the NodeImage wrapper
  const ctxProto = Object.getPrototypeOf(createCanvas(1, 1).getContext('2d'));
  const nativeDrawImage = ctxProto.drawImage;
  ctxProto.drawImage = function (image: any, ...rest: any[]) {
    return nativeDrawImage.call(this, image instanceof NodeImage ? image.decoded : image, ...rest);
  };
  g.Image = NodeImage;
  if (typeof g.document === 'undefined') {
    g.document = CANVAS_DOCUMENT;
  }
};

/** Just enough of `document` for images.ts: canvases only. */
const CANVAS_DOCUMENT = {
  createElement(tag: string) {
    if (String(tag).toLowerCase() === 'canvas') return createCanvas(300, 150);
    throw new Error(`document.createElement('${tag}') is not available in the CLI.`);
  },
};

/**
 * Runs `fn` with the fake `document` removed: MathJax (pre-rendered math) treats any global
 * `document` as a browser DOM, so exports must run in a plain Node environment.
 */
const withoutFakeDocument = async <T>(fn: () => Promise<T>): Promise<T> => {
  const g = globalThis as any;
  const active = g.document === CANVAS_DOCUMENT;
  if (active) delete g.document;
  try {
    return await fn();
  } finally {
    if (active) g.document = CANVAS_DOCUMENT;
  }
};

// ---------------------------------------------------------------------------
// Gemini transport: answer the app's /api/gemini/* routes with the SDK
// ---------------------------------------------------------------------------

const errorStatus = (err: any): number => {
  const s = Number(err?.status ?? err?.code ?? err?.error?.code);
  return Number.isInteger(s) && s >= 400 && s < 600 ? s : 500;
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The SDK's error messages are often (nested) JSON; keep the innermost human message. */
const sdkMessage = (raw: string): string => {
  let text = raw;
  for (let i = 0; i < 4; i++) {
    try {
      const parsed = JSON.parse(text);
      const inner = parsed?.error?.message ?? parsed?.message;
      if (typeof inner !== 'string') break;
      text = inner;
    } catch {
      break;
    }
  }
  return text.trim() || raw;
};

const errorResponse = (err: any) => {
  const raw = err instanceof Error ? err.message : String(err?.message ?? err);
  const message = sdkMessage(raw);
  const status = errorStatus(err);
  const body: Record<string, unknown> = { error: message, status };
  // Same hints the server route gives, so the client's retry/backoff logic behaves identically
  const retry = extractRetryDelaySeconds({ body: err, message: raw });
  if (retry !== undefined && retry > 0) body.retryDelaySeconds = retry;
  if (isDailyQuotaText(raw)) body.dailyQuota = true;
  return jsonResponse(body, status);
};

const installGeminiFetch = (apiKey: string, model: string) => {
  const ai = new GoogleGenAI({ apiKey });
  const realFetch = globalThis.fetch.bind(globalThis);

  const readRequest = (init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    return {
      model: typeof body.model === 'string' && body.model ? body.model : model,
      contents: body.contents,
      config: { ...(body.config || {}), ...(init?.signal ? { abortSignal: init.signal } : {}) },
    };
  };

  const shim = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : String(input?.url ?? '');
    let pathname = '';
    try {
      pathname = new URL(url, 'http://cli.local').pathname;
    } catch {
      pathname = '';
    }

    if (pathname === '/api/gemini/status') {
      return jsonResponse({ live: true, model, availableModels: [] });
    }

    if (pathname === '/api/gemini/generate') {
      try {
        const req = readRequest(init);
        const response = await ai.models.generateContent(req as any);
        return jsonResponse({ text: response.text || '' });
      } catch (err) {
        if (init?.signal?.aborted) throw err;
        return errorResponse(err);
      }
    }

    if (pathname === '/api/gemini/stream') {
      let iterator: AsyncIterable<any>;
      try {
        iterator = await ai.models.generateContentStream(readRequest(init) as any);
      } catch (err) {
        if (init?.signal?.aborted) throw err;
        return errorResponse(err);
      }
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            for await (const chunk of iterator) {
              if (chunk?.text) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunk.text })}\n\n`));
            }
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          } catch (err) {
            controller.error(err);
          }
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
    }

    return realFetch(input, init);
  };

  (globalThis as any).fetch = shim;
};

// ---------------------------------------------------------------------------
// Inputs -> page previews
// ---------------------------------------------------------------------------

/** Draws onto a white background (transparent PNGs would otherwise turn black in JPEG). */
const whiteCanvas = (width: number, height: number) => {
  const canvas = createCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
};

const rasterizePdf = async (file: string, opts: CliOptions): Promise<PagePreview[]> => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfModuleUrl = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs');
  if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
  }
  // Fonts for PDFs that reference the standard 14 fonts without embedding them
  // (pdf.js wants a trailing slash; forward slashes also work for Windows paths)
  const standardFontDataUrl = `${fileURLToPath(new URL('../../standard_fonts/', pdfModuleUrl)).replace(/\\/g, '/').replace(/\/?$/, '/')}`;
  const data = new Uint8Array(await readFile(file));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, standardFontDataUrl, verbosity: 0 }).promise;
  try {
    const previews: PagePreview[] = [];
    for (const pageNumber of resolvePages(opts.pages, doc.numPages)) {
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, PDF_TARGET_LONG_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const { canvas, ctx } = whiteCanvas(viewport.width, viewport.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      previews.push({
        pageNumber,
        imageBase64: canvas.toDataURL('image/jpeg', 0.92),
        width: canvas.width,
        height: canvas.height,
      });
      page.cleanup();
    }
    return previews;
  } finally {
    await doc.destroy();
  }
};

const imagesToPreviews = async (files: string[], opts: CliOptions): Promise<PagePreview[]> => {
  const previews: PagePreview[] = [];
  for (const pageNumber of resolvePages(opts.pages, files.length)) {
    const img = await loadImage(await readFile(files[pageNumber - 1]));
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.width, img.height));
    const { canvas, ctx } = whiteCanvas(img.width * scale, img.height * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    previews.push({
      pageNumber,
      imageBase64: canvas.toDataURL('image/jpeg', 0.92),
      width: canvas.width,
      height: canvas.height,
    });
  }
  return previews;
};

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

const errorPage = (preview: PagePreview, message: string, status: PageResult['status'] = 'error'): PageResult => ({
  pageNumber: preview.pageNumber,
  imageBase64: preview.imageBase64,
  htmlContent: '',
  accessibilityIssues: [],
  diagrams: [],
  status,
  error: message,
});

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

const convertOne = async (preview: PagePreview, opts: CliOptions, signal: AbortSignal, total: number): Promise<PageResult> => {
  const label = `Page ${preview.pageNumber}/${total}`;
  const started = Date.now();
  const requestOptions: RequestOptions = {
    signal,
    onWait: (seconds: number) => log(`  ${label}: model busy or rate limited, retrying in ${seconds} s...`),
  };

  let selections: ManualSelection[] = [];
  const initialWarnings: string[] = [];
  if (opts.mode === 'inline-diagrams' && opts.detect !== 'none') {
    try {
      const detection = await detectPageDiagrams(preview.imageBase64, opts.detect, requestOptions);
      selections = detection.selections;
      if (detection.warning) initialWarnings.push(detection.warning);
    } catch (err) {
      if (signal.aborted || isAbortError(err)) throw err;
      initialWarnings.push(`Diagram detection failed: ${messageOf(err)}`);
    }
  }

  log(`  ${label}: converting${selections.length ? ` (${selections.length} figure${selections.length === 1 ? '' : 's'})` : ''}...`);
  const result = await convertPage(preview, {
    conversionMode: opts.mode,
    speedPreset: opts.speed,
    selections,
    snapToInk: opts.snapToInk,
    redrawFigures: opts.redraw,
    initialWarnings,
    requestOptions,
    onStream: () => {},
  });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const warnings = result.warnings?.length ? `, ${result.warnings.length} warning(s)` : '';
  log(`  ${label}: done in ${secs} s${warnings}`);
  for (const w of result.warnings || []) log(`    ! ${w}`);
  return result;
};

/** Runs pages with a small worker pool; per-page failures become error results. */
const convertAll = async (previews: PagePreview[], opts: CliOptions, signal: AbortSignal): Promise<PageResult[]> => {
  const results: PageResult[] = new Array(previews.length);
  let next = 0;
  const worker = async () => {
    while (next < previews.length) {
      const index = next++;
      const preview = previews[index];
      if (signal.aborted) {
        results[index] = errorPage(preview, 'Conversion was stopped before this page finished.', 'cancelled');
        continue;
      }
      try {
        results[index] = await convertOne(preview, opts, signal, previews.length);
      } catch (err) {
        const cancelled = signal.aborted || isAbortError(err);
        results[index] = errorPage(preview, cancelled ? 'Conversion was stopped before this page finished.' : messageOf(err), cancelled ? 'cancelled' : 'error');
        if (!cancelled) log(`  Page ${preview.pageNumber}: FAILED - ${messageOf(err)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, previews.length) }, worker));
  return results;
};

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const writeFigureFiles = async (dir: string, files: ExportFile[], written: Set<string>) => {
  for (const f of files) {
    const target = path.join(dir, ...f.path.split('/'));
    if (written.has(target)) continue;
    const bytes = dataUrlToBytes(f.dataUrl);
    if (!bytes) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
    written.add(target);
  }
};

const writeOutputs = async (job: ConvertJob, pages: PageResult[], opts: CliOptions, dir: string): Promise<string[]> => {
  const okPages = pages.filter(p => p.status === 'ok');
  const docTitle = titleFromMarkdown(okPages[0]?.markdown);
  const base = safeFileBase(deriveBaseFileName(opts.name || '', job.originalName));
  await mkdir(dir, { recursive: true });
  const outputs: string[] = [];
  const figureFiles = new Set<string>();

  const out = async (ext: string, content: string) => {
    const target = path.join(dir, `${base}${ext}`);
    await writeFile(target, content, 'utf8');
    outputs.push(target);
  };

  if (opts.formats.includes('html')) {
    let originalFileBase64: string | null = null;
    if (job.kind === 'pdf' && opts.embedOriginal) {
      originalFileBase64 = `data:application/pdf;base64,${(await readFile(job.files[0])).toString('base64')}`;
    }
    let renderMath: ((html: string) => { html: string; css: string }) | undefined;
    if (opts.math === 'prerendered') {
      const { renderMathInFragment } = await import('../src/lib/mathRender.ts');
      renderMath = renderMathInFragment;
    }
    const html = buildExportHtml({
      pages: okPages,
      docTitle,
      conversionMode: opts.mode,
      layout: opts.layout,
      stylingOptions: CLI_STYLING,
      originalFileBase64,
      pdfFileName: `${base}.pdf`,
      sanitize: nodeSanitizeHtml,
      math: renderMath ? 'prerendered' : 'script',
      renderMath,
    });
    await out('.html', html);
  }

  if (opts.formats.includes('md')) {
    const md = buildMarkdownExport({ pages: okPages, docTitle, conversionMode: opts.mode, figures: 'files' });
    await writeFigureFiles(dir, md.files, figureFiles);
    await out('.md', md.markdown);
  }

  if (opts.formats.includes('tex')) {
    const tex = buildLatexExport({ pages: okPages, docTitle, conversionMode: opts.mode });
    await writeFigureFiles(dir, tex.files, figureFiles);
    await out('.tex', tex.tex);
  }

  if (opts.formats.includes('lms')) {
    const snippet = buildLmsSnippet({
      pages: okPages,
      docTitle,
      conversionMode: opts.mode,
      stylingOptions: CLI_STYLING,
      sanitize: nodeSanitizeHtml,
    });
    await out('.lms.html', snippet);
  }

  outputs.push(...figureFiles);
  return outputs;
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const main = async (): Promise<number> => {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(`${usageText()}\n`);
    return 0;
  }
  const plan = planJobs(opts.inputs, opts.name);
  const usageErrors = [...opts.errors, ...plan.errors];
  if (usageErrors.length > 0 || plan.jobs.length === 0) {
    for (const e of usageErrors) log(`Error: ${e}`);
    log(`\n${usageText()}`);
    return 2;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    log('Error: GEMINI_API_KEY is not set. Add it to .env in the project folder or to the environment.');
    return 2;
  }

  installCanvasPolyfills();
  installGeminiFetch(apiKey, opts.model);
  setDefaultModel(opts.model);

  // Ctrl+C stops the run (finished pages are still written); a second Ctrl+C exits at once
  const controller = new AbortController();
  process.on('SIGINT', () => {
    if (controller.signal.aborted) process.exit(130);
    log('\nStopping... (press Ctrl+C again to quit immediately)');
    controller.abort();
  });

  const outRoot = path.resolve(opts.outDir);
  let failed = false;

  for (const job of plan.jobs) {
    if (controller.signal.aborted) break;
    const label = job.kind === 'pdf' ? job.files[0] : `${job.files.length} image(s)`;
    log(`\n${label}`);
    try {
      log('  Reading pages...');
      const previews = job.kind === 'pdf' ? await rasterizePdf(job.files[0], opts) : await imagesToPreviews(job.files, opts);
      if (previews.length === 0) {
        log('  No pages selected (check --pages).');
        failed = true;
        continue;
      }

      const results = await convertAll(previews, opts, controller.signal);
      const ok = results.filter(r => r.status === 'ok').length;
      if (ok < results.length) failed = true;
      if (ok === 0) {
        log('  No page converted; nothing written.');
        continue;
      }

      const dir = plan.jobs.length > 1 ? path.join(outRoot, safeFileBase(job.originalName.replace(/\.[a-z0-9]+$/i, ''))) : outRoot;
      const written = await withoutFakeDocument(() => writeOutputs(job, results, opts, dir));
      log(`  ${ok}/${results.length} page(s) converted.`);
      for (const f of written) process.stdout.write(`${f}\n`);
    } catch (err) {
      failed = true;
      log(`  FAILED: ${messageOf(err)}`);
    }
  }

  if (controller.signal.aborted) log('\nStopped by user.');
  return failed || controller.signal.aborted ? 1 : 0;
};

main().then(
  code => process.exit(code),
  err => {
    log(`Fatal: ${err instanceof Error ? err.stack || err.message : String(err)}`);
    process.exit(1);
  }
);
