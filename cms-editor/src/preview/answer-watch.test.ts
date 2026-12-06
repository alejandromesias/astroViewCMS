import { describe, expect, it, vi } from 'vitest';
import { ANSWER_MS, createAnswerWatch } from './answer-watch.ts';

/** A fake timer: `schedule` queues the callback, `fire` runs the queued ones, `cancel` counts the cancelled timers. */
function fakeTimer() {
  const queued: {
    run: () => void;
    ms: number;
    cancelled: boolean;
    done: boolean;
  }[] = [];
  return {
    queued,
    schedule: (run: () => void, ms: number) => {
      const timer = { run, ms, cancelled: false, done: false };
      queued.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    fire() {
      for (const timer of queued)
        if (!timer.cancelled && !timer.done) {
          timer.done = true;
          timer.run();
        }
    },
  };
}

describe('createAnswerWatch', () => {
  it('is five seconds long by default', () => {
    expect(ANSWER_MS).toBe(5000);
    const timer = fakeTimer();
    const watch = createAnswerWatch({
      schedule: timer.schedule,
      onUnanswered: vi.fn(),
    });
    watch.arm();
    expect(timer.queued.map((item) => item.ms)).toStrictEqual([5000]);
  });

  it('reports no answer once the wait runs out', () => {
    const timer = fakeTimer();
    const onUnanswered = vi.fn();
    createAnswerWatch({
      schedule: timer.schedule,
      onUnanswered,
      ms: 5000,
    }).arm();
    expect(onUnanswered).not.toHaveBeenCalled();
    timer.fire();
    expect(onUnanswered).toHaveBeenCalledExactlyOnceWith();
  });

  it('does not report when the bridge answered in time', () => {
    const timer = fakeTimer();
    const onUnanswered = vi.fn();
    const watch = createAnswerWatch({ schedule: timer.schedule, onUnanswered });
    watch.arm();
    watch.answered();
    timer.fire();
    expect(onUnanswered).not.toHaveBeenCalled();
  });

  it('starts the wait again when armed twice, cancelling the first', () => {
    const timer = fakeTimer();
    const onUnanswered = vi.fn();
    const watch = createAnswerWatch({ schedule: timer.schedule, onUnanswered });
    watch.arm();
    watch.arm();
    expect(timer.queued.map((item) => item.cancelled)).toStrictEqual([
      true,
      false,
    ]);
    timer.fire();
    expect(onUnanswered).toHaveBeenCalledOnce();
  });

  it('reports once, and an answer after the wait has run out cancels nothing', () => {
    const timer = fakeTimer();
    const onUnanswered = vi.fn();
    const watch = createAnswerWatch({ schedule: timer.schedule, onUnanswered });
    watch.arm();
    timer.fire();
    watch.answered();
    timer.fire();
    expect(onUnanswered).toHaveBeenCalledOnce();
    expect(timer.queued[0]?.cancelled).toBe(false);
  });

  it('ends nothing when nothing was armed', () => {
    const timer = fakeTimer();
    const watch = createAnswerWatch({
      schedule: timer.schedule,
      onUnanswered: vi.fn(),
    });
    expect(() => watch.answered()).not.toThrow();
    expect(timer.queued).toStrictEqual([]);
  });
});
