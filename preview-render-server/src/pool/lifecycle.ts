// Runs the worker lifecycle steps (load, warm, exit) one at a time (WORKPLAN 3.0d, spike decision 2): the 3.0a spike saw a
// native crash when two workers loaded or warmed while another exited. An urgent step (the exit of a used worker, the load a
// render waits for) goes before the normal steps (a spare's load and warm) that are still queued; a step in progress is
// never interrupted.

export type Priority = 'urgent' | 'normal';

export interface Lifecycle {
  /** Runs `step` when no other step runs. Resolves or rejects as `step` does. */
  run<T>(step: () => Promise<T>, priority?: Priority): Promise<T>;
}

export function createLifecycle(): Lifecycle {
  const queues: Record<Priority, Array<() => Promise<void>>> = {
    urgent: [],
    normal: [],
  };
  let busy = false;

  async function pump(): Promise<void> {
    if (busy) return;
    const task = queues.urgent.shift() ?? queues.normal.shift();
    if (task === undefined) return;
    busy = true;
    try {
      await task();
    } finally {
      busy = false;
    }
    void pump();
  }

  return {
    run(step, priority = 'normal') {
      return new Promise((resolve, reject) => {
        queues[priority].push(() =>
          Promise.resolve().then(step).then(resolve, reject),
        );
        void pump();
      });
    },
  };
}
