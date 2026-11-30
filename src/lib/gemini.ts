/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Client helpers for talking to the server-side Gemini proxy routes
 * (`/api/gemini/generate` and `/api/gemini/stream`).
 *
 * Everything here is framework-free so it can be unit tested in Node with an
 * injected `fetch`. Errors are classified by HTTP status code rather than by
 * loose substring matching, retry delays advertised by the API (Retry-After
 * header, `retryDelaySeconds` JSON field, or Gemini RetryInfo `retryDelay`)
 * are honored, and every wait is abortable through an AbortSignal.
 */

/** HTTP status codes that are worth retrying. */
export const TRANSIENT_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504]);

/** Advertised retry delays longer than this are treated as "do not retry now". */
export const MAX_RETRY_DELAY_SECONDS = 120;

export type ErrorKind = 'aborted' | 'daily-quota' | 'transient' | 'fatal';

export interface GeminiErrorInit {
  status?: number;
  retryDelaySeconds?: number;
  dailyQuota?: boolean;
  transient?: boolean;
}

/** Error raised for a failed Gemini proxy request, carrying structured retry info. */
export class GeminiRequestError extends Error {
  status: number | undefined;
  retryDelaySeconds: number | undefined;
  dailyQuota: boolean;
  transient: boolean | undefined;

  constructor(message: string, init: GeminiErrorInit = {}) {
    super(message);
    this.name = 'GeminiRequestError';
    this.status = init.status;
    this.retryDelaySeconds = init.retryDelaySeconds;
    this.dailyQuota = Boolean(init.dailyQuota);
    this.transient = init.transient;
  }
}

/** Create the standard error used for user-initiated cancellation. */
export function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return Boolean(err) && typeof err === 'object' && (err as { name?: unknown }).name === 'AbortError';
}

const DURATION_RE = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/i;

/**
 * Parse a retry delay into seconds. Accepts:
 * - numbers (seconds),
 * - bare numeric strings ("12", "1.5"),
 * - Go/protobuf style durations ("12s", "500ms", "1m30s", "10h26m19.8s"),
 * - HTTP dates (Retry-After: Wed, 21 Oct 2026 07:28:00 GMT).
 * Returns undefined when the value cannot be understood.
 */
export function parseRetryDelay(value: unknown, now: number = Date.now()): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);

  const m = DURATION_RE.exec(text);
  if (m && (m[1] || m[2] || m[3] || m[4])) {
    const hours = m[1] ? Number(m[1]) : 0;
    const minutes = m[2] ? Number(m[2]) : 0;
    const seconds = m[3] ? Number(m[3]) : 0;
    const millis = m[4] ? Number(m[4]) : 0;
    return hours * 3600 + minutes * 60 + seconds + millis / 1000;
  }

  // HTTP-date form. Require a letter so plain garbage like "1-2" is not parsed as a date.
  if (/[a-z]/i.test(text)) {
    const at = Date.parse(text);
    if (Number.isFinite(at)) return Math.max(0, (at - now) / 1000);
  }
  return undefined;
}

export interface RetryDelaySources {
  headerValue?: string | null;
  body?: unknown;
  message?: string;
}

function findRetryInfoDelay(body: unknown): unknown {
  if (!body || typeof body !== 'object') return undefined;
  const container = (body as { error?: unknown }).error ?? body;
  if (!container || typeof container !== 'object') return undefined;
  const details = (container as { details?: unknown }).details;
  if (!Array.isArray(details)) return undefined;
  for (const detail of details) {
    if (detail && typeof detail === 'object') {
      const type = String((detail as Record<string, unknown>)['@type'] ?? '');
      const retryDelay = (detail as Record<string, unknown>).retryDelay;
      if (type.includes('RetryInfo') || retryDelay !== undefined) {
        if (retryDelay !== undefined) return retryDelay;
      }
    }
  }
  return undefined;
}

/** Pull a retry delay (seconds) out of whatever the server/API gave us. */
export function extractRetryDelaySeconds(sources: RetryDelaySources): number | undefined {
  const fromHeader = parseRetryDelay(sources.headerValue ?? undefined);
  if (fromHeader !== undefined) return fromHeader;

  const body = sources.body;
  if (body && typeof body === 'object') {
    const direct = parseRetryDelay((body as { retryDelaySeconds?: unknown }).retryDelaySeconds);
    if (direct !== undefined) return direct;
    const fromDetails = parseRetryDelay(findRetryInfoDelay(body));
    if (fromDetails !== undefined) return fromDetails;
  }

  const message = sources.message;
  if (typeof message === 'string' && message) {
    const json = /"retryDelay"\s*:\s*"([^"]+)"/.exec(message);
    if (json) {
      const parsed = parseRetryDelay(json[1]);
      if (parsed !== undefined) return parsed;
    }
    const prose = /retry in\s+([0-9][0-9.hms]*)/i.exec(message);
    if (prose) {
      const parsed = parseRetryDelay(prose[1].replace(/\.$/, ''));
      if (parsed !== undefined) return parsed;
    }
  }
  return undefined;
}

const DAILY_QUOTA_RE = /per\s*day|PerDay|daily limit|limit exceeded on Free Tier|limit:\s*20\b/i;

/** True when an error message describes a daily quota that a retry cannot fix. */
export function isDailyQuotaText(text: unknown): boolean {
  return typeof text === 'string' && DAILY_QUOTA_RE.test(text);
}

function getStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const status = (err as { status?: unknown }).status;
  if (typeof status === 'number' && Number.isFinite(status)) return status;
  if (typeof status === 'string' && /^\d{3}$/.test(status)) return Number(status);
  return undefined;
}

/** Decide what to do with an error: give up, retry, or stop because the user cancelled. */
export function classifyError(err: unknown): ErrorKind {
  if (isAbortError(err)) return 'aborted';
  const obj = (err && typeof err === 'object' ? err : {}) as {
    message?: unknown;
    dailyQuota?: unknown;
    transient?: unknown;
    retryDelaySeconds?: unknown;
  };
  const message = typeof obj.message === 'string' ? obj.message : String(err ?? '');
  const status = getStatus(err);

  if (obj.dailyQuota === true || ((status === 429 || status === undefined) && isDailyQuotaText(message))) {
    return 'daily-quota';
  }

  const retryDelay = typeof obj.retryDelaySeconds === 'number' ? obj.retryDelaySeconds : undefined;
  if (retryDelay !== undefined && retryDelay > MAX_RETRY_DELAY_SECONDS) {
    // The API is asking us to come back much later: treat like an exhausted quota.
    return 'daily-quota';
  }

  if (status !== undefined) {
    return TRANSIENT_STATUSES.has(status) || obj.transient === true ? 'transient' : 'fatal';
  }
  if (obj.transient === true) return 'transient';
  // fetch() rejects with a TypeError on network failures (offline, connection reset).
  if (err instanceof TypeError) return 'transient';
  return 'fatal';
}

export interface BackoffOptions {
  retryAfterSeconds?: number;
  baseMs?: number;
  maxMs?: number;
  random?: () => number;
}

/**
 * Delay before retry number `attempt` (1-based). Uses the server's advertised delay
 * when present, otherwise capped exponential backoff with "equal jitter".
 */
export function computeBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const { retryAfterSeconds, baseMs = 2000, maxMs = 60000, random = Math.random } = options;
  if (retryAfterSeconds !== undefined && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    const advertised = Math.min(retryAfterSeconds, MAX_RETRY_DELAY_SECONDS) * 1000;
    return Math.round(advertised + random() * 500);
  }
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  return Math.round(exp / 2 + random() * (exp / 2));
}

/** setTimeout as a promise that rejects with an AbortError when the signal fires. */
export function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

let defaultModel = 'gemini-3.1-flash-lite';

/** Model used when a request does not specify one. */
export function setDefaultModel(model: string): void {
  defaultModel = model;
}

export function getDefaultModel(): string {
  return defaultModel;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RequestOptions {
  signal?: AbortSignal;
  /** Called before each backoff wait with the rounded-up number of seconds and the attempt that failed. */
  onWait?: (seconds: number, attempt: number) => void;
  /** Total number of attempts (first try included). */
  maxRetries?: number;
  fetchImpl?: FetchLike;
  baseDelayMs?: number;
  random?: () => number;
}

function withModel(params: unknown): Record<string, unknown> {
  const copy: Record<string, unknown> =
    typeof params === 'object' && params !== null ? { ...(params as Record<string, unknown>) } : {};
  if (!copy.model) copy.model = defaultModel;
  return copy;
}

function resolveFetch(fetchImpl?: FetchLike): FetchLike {
  if (fetchImpl) return fetchImpl;
  return (input, init) => fetch(input, init);
}

function errorFromPayload(data: Record<string, unknown>, fallbackStatus: number | undefined, headerValue?: string | null): GeminiRequestError {
  const rawError = data.error;
  const message =
    (typeof rawError === 'string' ? rawError : rawError ? JSON.stringify(rawError) : '') ||
    `Server request failed with status ${fallbackStatus ?? 'unknown'}`;
  const status = typeof data.status === 'number' ? data.status : fallbackStatus;
  return new GeminiRequestError(message, {
    status,
    retryDelaySeconds: extractRetryDelaySeconds({ headerValue, body: data, message }),
    dailyQuota: data.dailyQuota === true || isDailyQuotaText(message),
  });
}

function nonJsonError(text: string, status: number): GeminiRequestError {
  const isHtml = text.trim().startsWith('<');
  return new GeminiRequestError(
    isHtml
      ? 'Server is warming up or temporarily overloaded (received gateway response).'
      : `Unexpected non-JSON response from server (${status}): ${text.slice(0, 100)}`,
    { status: isHtml ? 503 : status, transient: true },
  );
}

/** Turn a non-OK fetch Response into a GeminiRequestError. */
export async function readErrorResponse(res: Response): Promise<GeminiRequestError> {
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    const err = nonJsonError(text, res.status);
    err.retryDelaySeconds = extractRetryDelaySeconds({ headerValue: res.headers.get('retry-after') });
    return err;
  }
  if (!data || typeof data !== 'object') {
    return new GeminiRequestError(`Server request failed with status ${res.status}`, { status: res.status });
  }
  return errorFromPayload(data as Record<string, unknown>, res.status, res.headers.get('retry-after'));
}

/**
 * Shared retry loop: runs `attemptFn` until it succeeds, the error is not transient,
 * the attempts run out, or the signal aborts.
 */
async function runWithRetry<T>(attemptFn: (attempt: number) => Promise<T>, options: RequestOptions, defaultMax: number): Promise<T> {
  const { signal, onWait, maxRetries = defaultMax, baseDelayMs, random } = options;
  for (let attempt = 1; ; attempt++) {
    if (signal?.aborted) throw createAbortError();
    try {
      return await attemptFn(attempt);
    } catch (err) {
      if (signal?.aborted) throw createAbortError();
      const kind = classifyError(err);
      if (kind === 'aborted') throw createAbortError();
      if (kind !== 'transient' || attempt >= maxRetries) throw err;
      const retryAfterSeconds = (err as { retryDelaySeconds?: number }).retryDelaySeconds;
      const waitMs = computeBackoffMs(attempt, { retryAfterSeconds, baseMs: baseDelayMs, random });
      console.warn(`[Gemini API] Transient error (attempt ${attempt}/${maxRetries}). Retrying in ${waitMs}ms...`, err);
      onWait?.(Math.ceil(waitMs / 1000), attempt);
      await abortableDelay(waitMs, signal);
    }
  }
}

/** Unary generation through `/api/gemini/generate` with status-aware retries. */
export async function generateContentWithRetry(params: unknown, options: RequestOptions = {}): Promise<{ text: string }> {
  const body = JSON.stringify(withModel(params));
  const doFetch = resolveFetch(options.fetchImpl);
  return runWithRetry(async () => {
    const res = await doFetch('/api/gemini/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: options.signal,
    });
    if (!res.ok) throw await readErrorResponse(res);
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw nonJsonError(text, res.status);
    }
    const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    if (record.error) throw errorFromPayload(record, record.status as number | undefined);
    return { text: typeof record.text === 'string' ? record.text : '' };
  }, options, 4);
}

export interface StreamOptions extends RequestOptions {
  /** Checked periodically against the accumulated text; returning true ends the stream early. */
  stopWhen?: (accumulated: string) => boolean;
  /** How many new characters to accumulate between `stopWhen` checks. */
  stopCheckEveryChars?: number;
}

export interface StreamResult {
  text: string;
  /** True when `stopWhen` ended the stream before the model finished. */
  stoppedEarly: boolean;
}

/**
 * Streaming generation through `/api/gemini/stream` (Server-Sent Events).
 * Transient failures (before or during the stream) restart the stream with backoff;
 * `onChunk('', '')` is emitted on restart so live previews can reset.
 * An empty stream falls back to unary generation.
 */
export async function streamContentWithReader(
  params: unknown,
  onChunk: (accumulated: string, delta: string) => void,
  options: StreamOptions = {},
): Promise<StreamResult> {
  const payload = withModel(params);
  const body = JSON.stringify(payload);
  const doFetch = resolveFetch(options.fetchImpl);
  const { signal, stopWhen, stopCheckEveryChars = 800 } = options;

  return runWithRetry<StreamResult>(async (attempt) => {
    if (attempt > 1) onChunk('', '');
    // Internal controller so we can cut the stream ourselves (stopWhen) without aborting the caller's run.
    const inner = new AbortController();
    const forwardAbort = () => inner.abort();
    signal?.addEventListener('abort', forwardAbort, { once: true });
    try {
      const res = await doFetch('/api/gemini/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: inner.signal,
      });
      if (!res.ok) throw await readErrorResponse(res);

      const reader = res.body?.getReader();
      if (!reader) {
        const unary = await generateContentWithRetry(payload, options);
        return { text: unary.text, stoppedEarly: false };
      }

      const decoder = new TextDecoder();
      let accumulated = '';
      let buffer = '';
      let lastCheckedAt = 0;

      const handleLine = (line: string): boolean => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) return false;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return false;
        let parsed: unknown;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          return false;
        }
        if (!parsed || typeof parsed !== 'object') return false;
        const record = parsed as Record<string, unknown>;
        if (record.error) throw errorFromPayload(record, undefined);
        if (typeof record.text === 'string' && record.text) {
          accumulated += record.text;
          onChunk(accumulated, record.text);
          if (stopWhen && accumulated.length - lastCheckedAt >= stopCheckEveryChars) {
            lastCheckedAt = accumulated.length;
            if (stopWhen(accumulated)) return true;
          }
        }
        return false;
      };

      const stopEarly = async (): Promise<StreamResult> => {
        inner.abort();
        try {
          await reader.cancel();
        } catch {
          // Reader may already be closed by the abort; nothing to do.
        }
        return { text: accumulated, stoppedEarly: true };
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (handleLine(line)) return stopEarly();
        }
      }
      buffer += decoder.decode();
      if (buffer && handleLine(buffer)) return stopEarly();

      if (!accumulated) {
        const unary = await generateContentWithRetry(payload, options);
        return { text: unary.text, stoppedEarly: false };
      }
      return { text: accumulated, stoppedEarly: false };
    } finally {
      signal?.removeEventListener('abort', forwardAbort);
    }
  }, options, 3);
}
