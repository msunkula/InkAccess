/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialQueue } from '../src/lib/typesetQueue.ts';

const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

test('tasks run one at a time, in order', async () => {
  const q = createSerialQueue();
  const log: string[] = [];
  let running = 0;
  let maxRunning = 0;
  const task = (name: string, ms: number) => async () => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    log.push(`start ${name}`);
    await delay(ms);
    log.push(`end ${name}`);
    running--;
    return name;
  };
  const results = await Promise.all([q.enqueue(task('a', 20)), q.enqueue(task('b', 1)), q.enqueue(task('c', 5))]);
  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.equal(maxRunning, 1);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});

test('a failing task rejects but does not block later tasks', async () => {
  const q = createSerialQueue();
  const failed = q.enqueue(() => { throw new Error('boom'); });
  const next = q.enqueue(() => 42);
  await assert.rejects(failed, /boom/);
  assert.equal(await next, 42);
});

test('pending count and idle()', async () => {
  const q = createSerialQueue();
  assert.equal(q.pending, 0);
  q.enqueue(() => delay(5));
  q.enqueue(() => delay(5));
  assert.equal(q.pending, 2);
  await q.idle();
  assert.equal(q.pending, 0);
});
