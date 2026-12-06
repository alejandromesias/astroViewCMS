import { describe, expect, it } from 'vitest';
import { createLifecycle } from './lifecycle.ts';

/** A step that records when it starts and ends, and that the test finishes by hand. */
function gatedStep(log: string[], name: string) {
  let finish: () => void = () => undefined;
  const step = () =>
    new Promise<string>((resolve) => {
      log.push(`${name} start`);
      finish = () => {
        log.push(`${name} end`);
        resolve(name);
      };
    });
  return { step, finish: () => finish() };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createLifecycle', () => {
  it('runs one step at a time, in the order they were asked for', async () => {
    const log: string[] = [];
    const lifecycle = createLifecycle();
    const a = gatedStep(log, 'a');
    const b = gatedStep(log, 'b');
    const c = gatedStep(log, 'c');
    const results = [
      lifecycle.run(a.step),
      lifecycle.run(b.step),
      lifecycle.run(c.step),
    ];
    await tick();
    expect(log).toEqual(['a start']);
    a.finish();
    await tick();
    expect(log).toEqual(['a start', 'a end', 'b start']);
    b.finish();
    await tick();
    c.finish();
    expect(await Promise.all(results)).toEqual(['a', 'b', 'c']);
    expect(log).toEqual([
      'a start',
      'a end',
      'b start',
      'b end',
      'c start',
      'c end',
    ]);
  });

  it('puts an urgent step before the normal steps that wait, but not before the one running', async () => {
    const log: string[] = [];
    const lifecycle = createLifecycle();
    const a = gatedStep(log, 'running');
    const b = gatedStep(log, 'normal');
    const c = gatedStep(log, 'urgent');
    const done = [
      lifecycle.run(a.step),
      lifecycle.run(b.step),
      lifecycle.run(c.step, 'urgent'),
    ];
    await tick();
    expect(log).toEqual(['running start']);
    a.finish();
    await tick();
    expect(log).toEqual(['running start', 'running end', 'urgent start']);
    c.finish();
    await tick();
    b.finish();
    await Promise.all(done);
    expect(log.slice(-2)).toEqual(['normal start', 'normal end']);
  });

  it('keeps urgent steps in their own order', async () => {
    const log: string[] = [];
    const lifecycle = createLifecycle();
    const first = gatedStep(log, 'first');
    const u1 = gatedStep(log, 'u1');
    const u2 = gatedStep(log, 'u2');
    const done = [
      lifecycle.run(first.step),
      lifecycle.run(u1.step, 'urgent'),
      lifecycle.run(u2.step, 'urgent'),
    ];
    await tick();
    first.finish();
    await tick();
    u1.finish();
    await tick();
    u2.finish();
    await Promise.all(done);
    expect(log.filter((line) => line.endsWith('start'))).toEqual([
      'first start',
      'u1 start',
      'u2 start',
    ]);
  });

  it('passes a rejection to its caller and goes on with the next step', async () => {
    const lifecycle = createLifecycle();
    const failing = lifecycle.run(() =>
      Promise.reject(new Error('step failed')),
    );
    const next = lifecycle.run(() => Promise.resolve('after'));
    await expect(failing).rejects.toThrow('step failed');
    await expect(next).resolves.toBe('after');
  });

  it('passes a step that throws before it returns a promise', async () => {
    const lifecycle = createLifecycle();
    const failing = lifecycle.run(() => {
      throw new Error('threw at once');
    });
    await expect(failing).rejects.toThrow('threw at once');
    await expect(lifecycle.run(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it('runs a step asked for when the queue is empty again', async () => {
    const lifecycle = createLifecycle();
    await lifecycle.run(() => Promise.resolve('one'));
    await tick();
    await expect(lifecycle.run(() => Promise.resolve('two'))).resolves.toBe(
      'two',
    );
  });
});
