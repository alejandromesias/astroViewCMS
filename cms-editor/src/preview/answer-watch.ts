// The browser check of PHASE-3-DESIGN 9.4: after the frame's first load, the bridge must answer `preview:ready` within five
// seconds. The editor cannot read the frame's 401 across origins, so it only waits. `arm` starts the wait at the load;
// `answered` ends it. The timer is injected, so the tests run without a clock.

/** The milliseconds the bridge has to answer after the frame's load. */
export const ANSWER_MS = 5000;

export interface AnswerWatchOptions {
  /** Runs `run` after `ms` and returns a function that cancels it. */
  readonly schedule: (run: () => void, ms: number) => () => void;
  /** Called once when the wait runs out. */
  readonly onUnanswered: () => void;
  /** The wait. Defaults to ANSWER_MS. */
  readonly ms?: number;
}

export interface AnswerWatch {
  /** Starts the wait (again, if one runs). */
  arm(): void;
  /** Ends the wait: the bridge answered. */
  answered(): void;
}

export function createAnswerWatch(options: AnswerWatchOptions): AnswerWatch {
  const { schedule, onUnanswered, ms = ANSWER_MS } = options;
  let cancel: (() => void) | undefined;
  const end = () => {
    cancel?.();
    cancel = undefined;
  };
  return {
    arm() {
      end();
      cancel = schedule(() => {
        cancel = undefined;
        onUnanswered();
      }, ms);
    },
    answered: end,
  };
}
