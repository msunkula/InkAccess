/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiRequestError,
  abortableDelay,
  classifyError,
  computeBackoffMs,
  extractRetryDelaySeconds,
  generateContentWithRetry,
  isAbortError,
  isDailyQuotaText,
  parseRetryDelay,
  streamContentWithReader,
} from '../src/lib/gemini.ts';

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const sseResponse = (events: unknown[]) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const evt of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
};

const noJitter = () => 0;

test('parseRetryDelay understands durations, numbers and HTTP dates', () => {
  assert.equal(parseRetryDelay('12s'), 12);
  assert.equal(parseRetryDelay('1.5s'), 1.5);
  assert.equal(parseRetryDelay('500ms'), 0.5);
  assert.equal(parseRetryDelay('1m30s'), 90);
  assert.equal(parseRetryDelay('2m'), 120);
  assert.ok(Math.abs((parseRetryDelay('10h26m19.8s') ?? 0) - 37579.8) < 1e-6);
  assert.equal(parseRetryDelay('7'), 7);
  assert.equal(parseRetryDelay(3), 3);
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(parseRetryDelay('Thu, 01 Jan 2026 00:00:30 GMT', now), 30);
  assert.equal(parseRetryDelay(''), undefined);
  assert.equal(parseRetryDelay('soon-ish'), undefined);
  assert.equal(parseRetryDelay(-1), undefined);
  assert.equal(parseRetryDelay(null), undefined);
});

test('extractRetryDelaySeconds checks header, JSON field, RetryInfo and message text', () => {
  assert.equal(extractRetryDelaySeconds({ headerValue: '9' }), 9);
  assert.equal(extractRetryDelaySeconds({ body: { retryDelaySeconds: 4 } }), 4);
  assert.equal(
    extractRetryDelaySeconds({
      body: { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '12s' }] } },
    }),
    12,
  );
  assert.equal(
    extractRetryDelaySeconds({ message: 'got status 429. {"error":{"details":[{"retryDelay": "21s"}]}}' }),
    21,
  );
  assert.equal(extractRetryDelaySeconds({ message: 'Please retry in 3.25s.' }), 3.25);
  assert.equal(extractRetryDelaySeconds({ message: 'nothing here' }), undefined);
});

test('isDailyQuotaText separates daily limits from per-minute limits', () => {
  assert.equal(isDailyQuotaText('Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel-FreeTier'), true);
  assert.equal(isDailyQuotaText('You exceeded your current quota, requests per day'), true);
  assert.equal(isDailyQuotaText('Quota exceeded for metric GenerateRequestsPerMinutePerProjectPerModel'), false);
  assert.equal(isDailyQuotaText(undefined), false);
});

test('classifyError uses status codes rather than substrings', () => {
  for (const status of [429, 500, 502, 503, 504]) {
    assert.equal(classifyError(new GeminiRequestError('x', { status })), 'transient', `status ${status}`);
  }
  assert.equal(classifyError(new GeminiRequestError('x', { status: 400 })), 'fatal');
  assert.equal(classifyError(new GeminiRequestError('x', { status: 404 })), 'fatal');
  // A 400 whose message happens to contain "500" must not be retried.
  assert.equal(classifyError(new GeminiRequestError('max 500 tokens exceeded', { status: 400 })), 'fatal');
  assert.equal(classifyError(new GeminiRequestError('limit', { status: 429, dailyQuota: true })), 'daily-quota');
  assert.equal(classifyError(new GeminiRequestError('requests per day exceeded', { status: 429 })), 'daily-quota');
  assert.equal(classifyError(new GeminiRequestError('slow down', { status: 429, retryDelaySeconds: 3600 })), 'daily-quota');
  assert.equal(classifyError(new TypeError('Failed to fetch')), 'transient');
  assert.equal(classifyError(new Error('boom')), 'fatal');
  const abort = new Error('stop');
  abort.name = 'AbortError';
  assert.equal(classifyError(abort), 'aborted');
  assert.equal(isAbortError(abort), true);
});

test('computeBackoffMs honors retry-after and caps exponential growth', () => {
  assert.equal(computeBackoffMs(1, { retryAfterSeconds: 12, random: noJitter }), 12000);
  assert.equal(computeBackoffMs(1, { random: noJitter }), 1000);
  assert.equal(computeBackoffMs(2, { random: noJitter }), 2000);
  assert.equal(computeBackoffMs(3, { random: () => 1 }), 8000);
  assert.equal(computeBackoffMs(20, { random: () => 1 }), 60000);
  for (let i = 0; i < 50; i++) {
    const ms = computeBackoffMs(4);
    assert.ok(ms >= 8000 && ms <= 16000, `jittered value ${ms} out of range`);
  }
});

test('abortableDelay resolves normally and rejects when aborted', async () => {
  await abortableDelay(1);
  const controller = new AbortController();
  const pending = abortableDelay(10_000, controller.signal);
  controller.abort();
  await assert.rejects(pending, (err: unknown) => isAbortError(err));
  await assert.rejects(abortableDelay(10, controller.signal), (err: unknown) => isAbortError(err));
});

test('generateContentWithRetry retries a 503 and reports the advertised wait', async () => {
  let calls = 0;
  const waits: Array<[number, number]> = [];
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return jsonResponse(500, { error: 'overloaded', status: 503, retryDelaySeconds: 0.01 });
    return jsonResponse(200, { text: 'hello' });
  };
  const result = await generateContentWithRetry({ contents: [] }, { fetchImpl, onWait: (s, a) => waits.push([s, a]), random: noJitter });
  assert.equal(result.text, 'hello');
  assert.equal(calls, 2);
  assert.deepEqual(waits, [[1, 1]]);
});

test('generateContentWithRetry reads Retry-After header', async () => {
  let calls = 0;
  const waits: number[] = [];
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return jsonResponse(429, { error: 'rate limited' }, { 'Retry-After': '0' });
    return jsonResponse(200, { text: 'ok' });
  };
  await generateContentWithRetry({}, { fetchImpl, onWait: (s) => waits.push(s), random: noJitter });
  assert.deepEqual(waits, [0]);
});

test('generateContentWithRetry does not retry fatal errors or daily quota', async () => {
  let calls = 0;
  const fatal = async () => {
    calls++;
    return jsonResponse(400, { error: 'bad request', status: 400 });
  };
  await assert.rejects(generateContentWithRetry({}, { fetchImpl: fatal }), (err: unknown) => {
    return err instanceof GeminiRequestError && err.status === 400;
  });
  assert.equal(calls, 1);

  calls = 0;
  const daily = async () => {
    calls++;
    return jsonResponse(429, { error: 'quota', status: 429, dailyQuota: true });
  };
  await assert.rejects(generateContentWithRetry({}, { fetchImpl: daily }), (err: unknown) => classifyError(err) === 'daily-quota');
  assert.equal(calls, 1);
});

test('generateContentWithRetry gives up after maxRetries transient failures', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return jsonResponse(503, { error: 'unavailable' });
  };
  await assert.rejects(generateContentWithRetry({}, { fetchImpl, maxRetries: 3, baseDelayMs: 1 }));
  assert.equal(calls, 3);
});

test('generateContentWithRetry stops waiting as soon as the run is aborted', async () => {
  const controller = new AbortController();
  const fetchImpl = async () => jsonResponse(503, { error: 'unavailable', retryDelaySeconds: 30 });
  const started = Date.now();
  const pending = generateContentWithRetry({}, {
    fetchImpl,
    signal: controller.signal,
    onWait: () => setTimeout(() => controller.abort(), 5),
  });
  await assert.rejects(pending, (err: unknown) => isAbortError(err));
  assert.ok(Date.now() - started < 2000);
});

test('generateContentWithRetry treats a gateway HTML page as transient', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return new Response('<!doctype html><p>warming up</p>', { status: 200 });
    return jsonResponse(200, { text: 'ready' });
  };
  const res = await generateContentWithRetry({}, { fetchImpl, baseDelayMs: 1 });
  assert.equal(res.text, 'ready');
});

test('streamContentWithReader accumulates SSE chunks', async () => {
  const seen: string[] = [];
  const fetchImpl = async () => sseResponse([{ text: 'Hel' }, { text: 'lo' }]);
  const res = await streamContentWithReader({}, (acc) => seen.push(acc), { fetchImpl });
  assert.equal(res.text, 'Hello');
  assert.equal(res.stoppedEarly, false);
  assert.deepEqual(seen, ['Hel', 'Hello']);
});

test('streamContentWithReader stops early when stopWhen fires', async () => {
  const chunks = Array.from({ length: 50 }, () => ({ text: 'abcd' }));
  const fetchImpl = async () => sseResponse(chunks);
  const res = await streamContentWithReader({}, () => {}, {
    fetchImpl,
    stopCheckEveryChars: 8,
    stopWhen: (acc) => acc.length >= 40,
  });
  assert.equal(res.stoppedEarly, true);
  assert.equal(res.text.length, 40);
});

test('streamContentWithReader restarts after a mid-stream transient error', async () => {
  let calls = 0;
  const resets: string[] = [];
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return sseResponse([{ text: 'partial' }, { error: 'overloaded', status: 503 }]);
    return sseResponse([{ text: 'full answer' }]);
  };
  const res = await streamContentWithReader({}, (acc) => resets.push(acc), { fetchImpl, baseDelayMs: 1 });
  assert.equal(res.text, 'full answer');
  assert.equal(calls, 2);
  assert.ok(resets.includes(''), 'preview reset on restart');
});

test('streamContentWithReader falls back to unary when the stream is empty', async () => {
  const urls: string[] = [];
  const fetchImpl = async (url: string) => {
    urls.push(url);
    if (url.endsWith('/stream')) return sseResponse([]);
    return jsonResponse(200, { text: 'unary' });
  };
  const res = await streamContentWithReader({}, () => {}, { fetchImpl });
  assert.equal(res.text, 'unary');
  assert.deepEqual(urls, ['/api/gemini/stream', '/api/gemini/generate']);
});
