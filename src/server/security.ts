/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Pure request-hardening helpers for the Express server: model allowlist,
 * generation-config sanitizing, an in-memory sliding-window rate limiter,
 * feedback validation, bearer-token checks and env parsing. Nothing here
 * imports Express, so it can be unit tested with node:test.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export interface ModelInfo {
  id: string;
  name: string;
  tag: string;
}

export const MODEL_INFO: ModelInfo[] = [
  { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', tag: 'Fastest' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', tag: 'Balanced' },
  { id: 'gemini-3.8-pro', name: 'Gemini 3.8 Pro', tag: 'In-Depth' },
];

export const ALLOWED_MODELS: readonly string[] = MODEL_INFO.map((m) => m.id);

/**
 * Resolve a client-requested model id. Missing/blank values fall back to the
 * default; anything not on the allowlist returns null (caller answers 400).
 */
export function resolveModel(requested: unknown, defaultModel: string): string | null {
  if (requested === undefined || requested === null || requested === '') return defaultModel;
  if (typeof requested !== 'string') return null;
  const id = requested.trim();
  return ALLOWED_MODELS.includes(id) ? id : null;
}

// ---------------------------------------------------------------------------
// Generation config
// ---------------------------------------------------------------------------

export const DEFAULT_MAX_OUTPUT_TOKENS = 32768;
const ALLOWED_MIME_TYPES = ['application/json', 'text/plain'];
const MAX_SCHEMA_CHARS = 20000;

/** The vetted subset of generation config forwarded upstream. */
export interface SanitizedGenerationConfig {
  responseMimeType?: string;
  // Kept loose on purpose: the SDK's Schema type is structurally checked upstream
  responseSchema?: any;
  temperature?: number;
  topP?: number;
  topK?: number;
  thinkingConfig?: { thinkingBudget: number };
  maxOutputTokens: number;
}

export interface SanitizeOptions {
  /** Upper bound applied to maxOutputTokens (also used when the client sends none). */
  maxOutputTokens?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

/**
 * Build the generation config actually forwarded to Gemini. Only a vetted
 * subset of client fields survives:
 * - responseMimeType (application/json or text/plain) and responseSchema (a
 *   plain object of bounded size) for the JSON passes,
 * - temperature (0..2), topP (0..1), topK (1..100), clamped,
 * - thinkingConfig.thinkingBudget (an integer, -1 = dynamic, capped).
 * maxOutputTokens is always set to min(client value, cap). Everything else
 * (tools, systemInstruction, safetySettings, cachedContent, ...) is dropped.
 */
export function sanitizeGenerationConfig(
  config: unknown,
  options: SanitizeOptions = {},
): SanitizedGenerationConfig {
  const cap = Math.max(1, Math.floor(options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS));
  const out: SanitizedGenerationConfig = { maxOutputTokens: cap };
  const src = isPlainObject(config) ? config : {};

  if (typeof src.responseMimeType === 'string' && ALLOWED_MIME_TYPES.includes(src.responseMimeType)) {
    out.responseMimeType = src.responseMimeType;
  }
  if (isPlainObject(src.responseSchema)) {
    let size = Infinity;
    try {
      size = JSON.stringify(src.responseSchema).length;
    } catch {
      size = Infinity;
    }
    if (size <= MAX_SCHEMA_CHARS) out.responseSchema = src.responseSchema;
  }

  const temperature = clampNumber(src.temperature, 0, 2);
  if (temperature !== undefined) out.temperature = temperature;
  const topP = clampNumber(src.topP, 0, 1);
  if (topP !== undefined) out.topP = topP;
  const topK = clampNumber(src.topK, 1, 100);
  if (topK !== undefined) out.topK = Math.round(topK);

  if (isPlainObject(src.thinkingConfig)) {
    const budget = clampNumber(src.thinkingConfig.thinkingBudget, -1, cap);
    if (budget !== undefined) out.thinkingConfig = { thinkingBudget: Math.round(budget) };
  }

  const requestedMax = clampNumber(src.maxOutputTokens, 1, cap);
  out.maxOutputTokens = requestedMax !== undefined ? Math.floor(requestedMax) : cap;

  return out;
}

/** Basic shape check for the `contents` field: non-empty string, object or array. */
export function isValidContents(contents: unknown): boolean {
  if (typeof contents === 'string') return contents.length > 0;
  if (Array.isArray(contents)) return contents.length > 0 && contents.length <= 500;
  return isPlainObject(contents);
}

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  allowed: boolean;
  /** Remaining requests in the current window after this one (0 when blocked). */
  remaining: number;
  /** Whole seconds until a new request would be accepted (0 when allowed). */
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  /** Injected clock for tests. */
  now?: () => number;
  /** Bound on distinct tracked keys; the oldest keys are evicted beyond it. */
  maxKeys?: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  prune(): void;
  size(): number;
}

/**
 * Sliding-window-log limiter: each key keeps the timestamps of its accepted
 * requests within the last windowMs. Rejected requests are not recorded, so a
 * client that keeps hammering is not locked out longer than the window.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const windowMs = Math.max(1, options.windowMs);
  const max = Math.max(1, Math.floor(options.max));
  const now = options.now ?? Date.now;
  const maxKeys = Math.max(1, options.maxKeys ?? 10000);
  const hits = new Map<string, number[]>();

  const trim = (list: number[], t: number) => {
    const cutoff = t - windowMs;
    let i = 0;
    while (i < list.length && list[i] <= cutoff) i++;
    if (i > 0) list.splice(0, i);
  };

  const prune = () => {
    const t = now();
    for (const [key, list] of hits) {
      trim(list, t);
      if (list.length === 0) hits.delete(key);
    }
  };

  const check = (key: string): RateLimitResult => {
    const t = now();
    let list = hits.get(key);
    if (list) {
      trim(list, t);
    } else {
      if (hits.size >= maxKeys) prune();
      while (hits.size >= maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest === undefined) break;
        hits.delete(oldest);
      }
      list = [];
      hits.set(key, list);
    }

    if (list.length >= max) {
      const waitMs = list[0] + windowMs - t;
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    list.push(t);
    return { allowed: true, remaining: max - list.length, retryAfterSeconds: 0 };
  };

  return { check, prune, size: () => hits.size };
}

/** JSON body for a 429 that matches the client's existing retry handling. */
export function rateLimitBody(retryAfterSeconds: number) {
  return {
    error: `Too many requests. Please wait ${retryAfterSeconds} s and try again.`,
    status: 429,
    retryDelaySeconds: retryAfterSeconds,
  };
}

/**
 * Client address for requests that bypass Express (the WebSocket upgrade).
 * trustProxy mirrors Express' setting: false ignores X-Forwarded-For, true uses
 * the left-most entry, and a number n trusts n proxy hops from the right.
 */
export function clientIpFrom(
  remoteAddress: string | undefined,
  forwardedFor: string | string[] | undefined,
  trustProxy: boolean | number | string | undefined,
): string {
  const direct = remoteAddress || 'unknown';
  if (!trustProxy) return direct;
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  if (!header) return direct;
  const chain = header.split(',').map((s) => s.trim()).filter(Boolean);
  if (chain.length === 0) return direct;
  if (typeof trustProxy === 'number') {
    // Address list as seen by us: [...forwarded, direct]; skip `trustProxy` hops from the right.
    const all = [...chain, direct];
    const index = Math.max(0, all.length - 1 - trustProxy);
    return all[index];
  }
  return chain[0];
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export const FEEDBACK_MIN_RATING = 1;
export const FEEDBACK_MAX_RATING = 5;
export const FEEDBACK_MAX_COMMENT = 2000;
const FEEDBACK_KEYS = ['rating', 'comment', 'timestamp'];

export type FeedbackValidation =
  | { ok: true; value: { rating: number; comment: string | null } }
  | { ok: false; error: string };

/**
 * Validate a POST /api/feedback body. rating must be an integer in 1..5,
 * comment an optional string up to 2000 characters, timestamp an optional
 * string (ignored; the server records its own). Unknown keys are rejected.
 */
export function validateFeedback(body: unknown): FeedbackValidation {
  if (!isPlainObject(body)) return { ok: false, error: 'Feedback must be a JSON object.' };
  const extra = Object.keys(body).filter((k) => !FEEDBACK_KEYS.includes(k));
  if (extra.length > 0) return { ok: false, error: `Unexpected field(s): ${extra.join(', ')}.` };

  const { rating, comment, timestamp } = body;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < FEEDBACK_MIN_RATING || rating > FEEDBACK_MAX_RATING) {
    return { ok: false, error: `rating must be an integer from ${FEEDBACK_MIN_RATING} to ${FEEDBACK_MAX_RATING}.` };
  }
  if (comment !== undefined && comment !== null && typeof comment !== 'string') {
    return { ok: false, error: 'comment must be a string.' };
  }
  if (typeof comment === 'string' && comment.length > FEEDBACK_MAX_COMMENT) {
    return { ok: false, error: `comment must be at most ${FEEDBACK_MAX_COMMENT} characters.` };
  }
  if (timestamp !== undefined && timestamp !== null && (typeof timestamp !== 'string' || timestamp.length > 64)) {
    return { ok: false, error: 'timestamp must be a short string.' };
  }
  const trimmed = typeof comment === 'string' ? comment.trim() : '';
  return { ok: true, value: { rating, comment: trimmed.length > 0 ? trimmed : null } };
}

// ---------------------------------------------------------------------------
// Admin token
// ---------------------------------------------------------------------------

export type BearerCheck = 'disabled' | 'unauthorized' | 'ok';

/** Compare two secrets in constant time (hashing first equalizes lengths). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Check an Authorization header against the configured admin token.
 * 'disabled' when no token is configured (route should 404), 'unauthorized'
 * for a missing/wrong token (401), 'ok' otherwise.
 */
export function checkBearer(header: string | undefined, token: string | undefined): BearerCheck {
  if (!token) return 'disabled';
  const match = typeof header === 'string' ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  if (!match) return 'unauthorized';
  return safeEqual(match[1].trim(), token) ? 'ok' : 'unauthorized';
}

// ---------------------------------------------------------------------------
// Env parsing
// ---------------------------------------------------------------------------

/** Parse an integer env value, falling back to `fallback` and clamping to [min, max]. */
export function envInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = value === undefined || value.trim() === '' ? NaN : Number(value);
  const v = Number.isFinite(n) ? Math.floor(n) : fallback;
  return Math.min(max, Math.max(min, v));
}

/** Accept body-parser size strings such as "15mb", "500kb" or "1048576"; else fallback. */
export function parseBodyLimit(value: string | undefined, fallback = '15mb'): string {
  if (!value) return fallback;
  const v = value.trim().toLowerCase();
  return /^\d+(\.\d+)?\s*(b|kb|mb)?$/.test(v) ? v.replace(/\s+/g, '') : fallback;
}

/** Map TRUST_PROXY to an Express "trust proxy" value (false when unset). */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (!value) return false;
  const v = value.trim();
  if (v === '' || /^(false|0|no)$/i.test(v)) return false;
  if (/^(true|yes)$/i.test(v)) return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}
