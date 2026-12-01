/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure helpers for autosaved sessions and `.inkaccess.json` project files:
 * building the record, validating/migrating loaded data and restoring page status.
 * No browser APIs here (IndexedDB lives in storage.ts), so everything is node-testable.
 */

import type {
  ConversionMode,
  DetectionEngine,
  DetectionMode,
  LayoutFormat,
  ManualSelection,
  PagePreview,
  PageResult,
  PageStatus,
  SpeedPreset,
  StylingOptions,
} from './types.ts';

/** Bump when the record shape changes, and teach `migrateSession` the old shape. */
export const FORMAT_VERSION = 1;
/** Marks a downloaded project file (absent on records read straight from IndexedDB). */
export const PROJECT_KIND = 'inkaccess-project';
export const PROJECT_EXTENSION = '.inkaccess.json';
/** How many autosaved sessions are kept. */
export const MAX_SESSIONS = 10;

export const INTERRUPTED_MESSAGE =
  'This page was not finished when the session was saved. Use Retry to convert it.';

export interface SessionSettings {
  conversionMode: ConversionMode;
  diagramDetectionMode: DetectionMode;
  detectionEngine: DetectionEngine;
  snapToInk: boolean;
  /** Optional SVG "Redraw" pass for figures (off by default). */
  redrawFigures: boolean;
  noteLayoutFormat: LayoutFormat;
  stylingOptions: StylingOptions;
  speedPreset: SpeedPreset;
  selectedModel: string;
  customFileName: string;
}

/** Same defaults as the App's initial state. */
export const DEFAULT_SETTINGS: SessionSettings = {
  conversionMode: 'inline-diagrams',
  diagramDetectionMode: 'auto',
  detectionEngine: 'gemini-ink',
  snapToInk: true,
  redrawFigures: false,
  noteLayoutFormat: 'continuous',
  stylingOptions: {
    primaryColor: '#0c0d0d',
    fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    contentMaxWidth: '1100px',
    lineHeight: '1.6',
    fontSize: '16px',
  },
  speedPreset: 'turbo',
  selectedModel: 'gemini-3.1-flash-lite',
  customFileName: '',
};

export interface SessionRecord {
  kind?: typeof PROJECT_KIND;
  formatVersion: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: SessionSettings;
  originalFileName: string;
  /** data: URL of the uploaded PDF; dropped when storage is short on space. */
  originalFileBase64?: string;
  /** Small data: URL preview of page 1 for the recent sessions list. */
  thumbnail?: string;
  previews: PagePreview[];
  manualSelections: Record<number, ManualSelection[]>;
  /** Only finished pages (ok / error / cancelled / interrupted); streaming text is never saved. */
  results: PageResult[];
  detectionWarnings?: Record<number, string>;
  /** True when a conversion was running at save time (unfinished pages become 'interrupted'). */
  inProgress?: boolean;
}

/** What the recent sessions list shows (no page images). */
export interface SessionMeta {
  id: string;
  name: string;
  updatedAt: number;
  pageCount: number;
  thumbnail?: string;
}

/** Thrown for files/records that cannot be opened; `message` is user-facing. */
export class SessionFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SessionFormatError';
  }
}

export function createSessionId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Display name: the custom file name if set, else the PDF name without its extension. */
export function sessionName(customFileName: string, originalFileName: string): string {
  const custom = (customFileName || '').trim().replace(/\.(html|pdf)$/i, '');
  if (custom) return custom;
  const base = (originalFileName || '').trim().replace(/\.pdf$/i, '');
  return base || 'Untitled notes';
}

export interface SessionInput {
  id: string;
  createdAt?: number;
  settings: SessionSettings;
  originalFileName: string;
  originalFileBase64?: string | null;
  thumbnail?: string | null;
  previews: PagePreview[];
  manualSelections: Record<number, ManualSelection[]>;
  results: PageResult[];
  detectionWarnings?: Record<number, string>;
  inProgress?: boolean;
  now?: number;
}

/** Build the record that is stored in IndexedDB (and, with `kind`, written to project files). */
export function serializeSession(input: SessionInput): SessionRecord {
  const now = input.now ?? Date.now();
  const record: SessionRecord = {
    formatVersion: FORMAT_VERSION,
    id: input.id,
    name: sessionName(input.settings.customFileName, input.originalFileName),
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    settings: { ...input.settings, stylingOptions: { ...input.settings.stylingOptions } },
    originalFileName: input.originalFileName,
    previews: input.previews.map((p) => ({ ...p })),
    manualSelections: { ...input.manualSelections },
    results: input.results.map((r) => ({ ...r })),
  };
  if (input.originalFileBase64) record.originalFileBase64 = input.originalFileBase64;
  if (input.thumbnail) record.thumbnail = input.thumbnail;
  if (input.detectionWarnings && Object.keys(input.detectionWarnings).length > 0) {
    record.detectionWarnings = { ...input.detectionWarnings };
  }
  if (input.inProgress) record.inProgress = true;
  return record;
}

/** The same record without the (possibly large) original PDF. */
export function withoutOriginalFile(record: SessionRecord): SessionRecord {
  const copy: SessionRecord = { ...record };
  delete copy.originalFileBase64;
  return copy;
}

const KNOWN_STATUSES: PageStatus[] = ['ok', 'error', 'cancelled', 'interrupted'];

/**
 * Page results as they should appear after a restore:
 * - a result with an unknown status (e.g. one saved as 'processing') becomes 'interrupted',
 * - when a conversion was running at save time, every page without a result gets an
 *   'interrupted' placeholder so it can be retried.
 * Sorted by page number.
 */
export function restoredStatus(
  results: PageResult[],
  previews: PagePreview[],
  inProgress: boolean,
): PageResult[] {
  const byPage = new Map<number, PageResult>();
  for (const r of results) {
    const status = r.status as string | undefined;
    if (status && (KNOWN_STATUSES as string[]).includes(status)) {
      byPage.set(r.pageNumber, r);
    } else if (status === undefined && r.htmlContent) {
      // Results saved before page status existed were always successful
      byPage.set(r.pageNumber, { ...r, status: 'ok' });
    } else {
      byPage.set(r.pageNumber, { ...r, status: 'interrupted', error: INTERRUPTED_MESSAGE });
    }
  }
  if (inProgress) {
    for (const p of previews) {
      if (byPage.has(p.pageNumber)) continue;
      byPage.set(p.pageNumber, {
        pageNumber: p.pageNumber,
        imageBase64: p.imageBase64,
        htmlContent: '',
        accessibilityIssues: [],
        diagrams: [],
        status: 'interrupted',
        error: INTERRUPTED_MESSAGE,
      });
    }
  }
  return Array.from(byPage.values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const NOT_A_PROJECT = 'This is not an InkAccess project file.';

/**
 * Bring an older record up to FORMAT_VERSION. There is only version 1 so far; this is
 * the single place future shape changes are handled.
 */
export function migrateSession(raw: Record<string, unknown>): Record<string, unknown> {
  const version = raw.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new SessionFormatError(`${NOT_A_PROJECT} (missing or invalid format version)`);
  }
  if (version > FORMAT_VERSION) {
    throw new SessionFormatError(
      `This project was created by a newer version of InkAccess (format ${version}; this app reads up to format ${FORMAT_VERSION}). Please update the app to open it.`,
    );
  }
  // version === FORMAT_VERSION: nothing to do yet
  return raw;
}

const validPreview = (p: unknown): boolean =>
  isObject(p) && typeof p.pageNumber === 'number' && typeof p.imageBase64 === 'string';

const validResult = (r: unknown): boolean =>
  isObject(r) && typeof r.pageNumber === 'number' &&
  (r.htmlContent === undefined || typeof r.htmlContent === 'string') &&
  (r.diagrams === undefined || Array.isArray(r.diagrams));

function pick<T>(value: unknown, fallback: T, allowed?: readonly unknown[]): T {
  if (value === undefined || value === null) return fallback;
  if (allowed && !allowed.includes(value)) return fallback;
  if (typeof value !== typeof fallback) return fallback;
  return value as T;
}

function settingsFrom(raw: unknown): SessionSettings {
  const s: Record<string, unknown> = isObject(raw) ? raw : {};
  const styling: Record<string, unknown> = isObject(s.stylingOptions) ? s.stylingOptions : {};
  const d = DEFAULT_SETTINGS;
  return {
    conversionMode: pick<ConversionMode>(s.conversionMode, d.conversionMode, ['transcription', 'inline-diagrams', 'side-by-side']),
    diagramDetectionMode: pick<DetectionMode>(s.diagramDetectionMode, d.diagramDetectionMode, ['manual', 'auto']),
    detectionEngine: pick<DetectionEngine>(s.detectionEngine, d.detectionEngine, ['gemini-ink', 'ink-only']),
    snapToInk: pick<boolean>(s.snapToInk, d.snapToInk),
    redrawFigures: pick<boolean>(s.redrawFigures, d.redrawFigures),
    noteLayoutFormat: pick<LayoutFormat>(s.noteLayoutFormat, d.noteLayoutFormat, ['continuous', 'paginated']),
    stylingOptions: {
      primaryColor: pick<string>(styling.primaryColor, d.stylingOptions.primaryColor),
      fontFamily: pick<string>(styling.fontFamily, d.stylingOptions.fontFamily),
      contentMaxWidth: pick<string>(styling.contentMaxWidth, d.stylingOptions.contentMaxWidth),
      lineHeight: pick<string>(styling.lineHeight, d.stylingOptions.lineHeight),
      fontSize: pick<string>(styling.fontSize, d.stylingOptions.fontSize),
    },
    speedPreset: pick<SpeedPreset>(s.speedPreset, d.speedPreset, ['turbo', 'quality']),
    selectedModel: pick<string>(s.selectedModel, d.selectedModel),
    customFileName: pick<string>(s.customFileName, d.customFileName),
  };
}

/**
 * Validate and migrate a stored record or parsed project file. Throws SessionFormatError
 * with a user-facing message for anything that cannot be opened.
 */
export function deserializeSession(input: unknown): SessionRecord {
  if (!isObject(input)) throw new SessionFormatError(NOT_A_PROJECT);
  if (input.kind !== undefined && input.kind !== PROJECT_KIND) throw new SessionFormatError(NOT_A_PROJECT);

  const raw = migrateSession(input);

  if (typeof raw.id !== 'string' || raw.id.trim() === '') {
    throw new SessionFormatError(`${NOT_A_PROJECT} (missing session id)`);
  }
  if (!Array.isArray(raw.previews) || !raw.previews.every(validPreview)) {
    throw new SessionFormatError(`${NOT_A_PROJECT} (page images are missing or damaged)`);
  }
  const rawResults: unknown = raw.results === undefined ? [] : raw.results;
  if (!Array.isArray(rawResults) || !rawResults.every(validResult)) {
    throw new SessionFormatError(`${NOT_A_PROJECT} (converted pages are damaged)`);
  }
  if (raw.manualSelections !== undefined && !isObject(raw.manualSelections)) {
    throw new SessionFormatError(`${NOT_A_PROJECT} (diagram selections are damaged)`);
  }

  const settings = settingsFrom(raw.settings);
  const originalFileName = typeof raw.originalFileName === 'string' && raw.originalFileName
    ? raw.originalFileName
    : 'original_notes.pdf';
  const now = Date.now();

  const results: PageResult[] = (rawResults as Record<string, unknown>[]).map((r) => ({
    ...(r as unknown as PageResult),
    htmlContent: typeof r.htmlContent === 'string' ? r.htmlContent : '',
    accessibilityIssues: Array.isArray(r.accessibilityIssues) ? (r.accessibilityIssues as PageResult['accessibilityIssues']) : [],
    diagrams: Array.isArray(r.diagrams) ? (r.diagrams as PageResult['diagrams']) : [],
  }));

  const record: SessionRecord = {
    formatVersion: FORMAT_VERSION,
    id: raw.id as string,
    name: typeof raw.name === 'string' && raw.name.trim()
      ? raw.name
      : sessionName(settings.customFileName, originalFileName),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    settings,
    originalFileName,
    previews: raw.previews as PagePreview[],
    manualSelections: (raw.manualSelections as Record<number, ManualSelection[]> | undefined) ?? {},
    results,
  };
  if (typeof raw.originalFileBase64 === 'string' && raw.originalFileBase64) {
    record.originalFileBase64 = raw.originalFileBase64;
  }
  if (typeof raw.thumbnail === 'string' && raw.thumbnail) record.thumbnail = raw.thumbnail;
  if (isObject(raw.detectionWarnings)) record.detectionWarnings = raw.detectionWarnings as Record<number, string>;
  if (raw.inProgress === true) record.inProgress = true;
  return record;
}

/** Metadata for the recent sessions list. */
export function sessionMeta(record: SessionRecord): SessionMeta {
  return {
    id: record.id,
    name: record.name,
    updatedAt: record.updatedAt,
    pageCount: record.previews.length,
    thumbnail: record.thumbnail,
  };
}

/** Ids to delete so that only the `keep` most recently updated sessions remain (`protectId` is always kept). */
export function pruneList(metas: Pick<SessionMeta, 'id' | 'updatedAt'>[], keep = MAX_SESSIONS, protectId?: string): string[] {
  const sorted = [...metas].sort((a, b) => b.updatedAt - a.updatedAt);
  const kept = new Set<string>();
  if (protectId && sorted.some((m) => m.id === protectId)) kept.add(protectId);
  for (const m of sorted) {
    if (kept.size >= Math.max(0, keep)) break;
    kept.add(m.id);
  }
  return sorted.filter((m) => !kept.has(m.id)).map((m) => m.id);
}

/** `<name>.inkaccess.json`, with characters that are invalid in file names replaced. */
export function projectFileName(name: string): string {
  const safe = (name || '')
    .replace(/\.inkaccess\.json$/i, '')
    .replace(/\.(html|pdf|json)$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim();
  return `${safe || 'inkaccess-project'}${PROJECT_EXTENSION}`;
}

/** Project file text for a record (the running flag is not carried into files). */
export function toProjectJson(record: SessionRecord): string {
  const copy: SessionRecord = { ...record, kind: PROJECT_KIND };
  delete copy.inProgress;
  return JSON.stringify(copy);
}

/** Parse, validate and migrate a project file. Throws SessionFormatError with a clear message. */
export function parseProjectJson(text: string): SessionRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SessionFormatError(`${NOT_A_PROJECT} (it is not valid JSON)`);
  }
  if (!isObject(parsed) || parsed.kind !== PROJECT_KIND) {
    throw new SessionFormatError(NOT_A_PROJECT);
  }
  return deserializeSession(parsed);
}
