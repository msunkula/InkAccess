/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * A tiny serial promise queue. MathJax must not typeset two subtrees at the same
 * time (its document state is shared), so every typeset request goes through one
 * queue. A failing task rejects its own promise but never blocks later tasks.
 */

export interface SerialQueue {
  /** Run `task` after every previously enqueued task has settled. */
  enqueue<T>(task: () => T | Promise<T>): Promise<T>;
  /** Number of tasks queued or running. */
  readonly pending: number;
  /** Resolves once everything enqueued so far has settled. */
  idle(): Promise<void>;
}

export const createSerialQueue = (): SerialQueue => {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;

  const enqueue = <T,>(task: () => T | Promise<T>): Promise<T> => {
    pending++;
    const run = tail.then(() => task());
    // The chain continues whether or not this task fails
    tail = run.then(
      () => { pending--; },
      () => { pending--; }
    );
    return run;
  };

  return {
    enqueue,
    get pending() { return pending; },
    idle: () => tail.then(() => undefined),
  };
};
