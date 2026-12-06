import { describe, expect, it } from 'vitest';
import { resolveRenderIsolation } from './render-isolation.ts';

describe('resolveRenderIsolation', () => {
  it('defaults to auto with two spares', () => {
    expect(resolveRenderIsolation(undefined)).toEqual({
      mode: 'auto',
      spares: 2,
      idleMinutes: 15,
    });
  });

  it.each(['fresh', 'shared', 'auto'] as const)(
    'accepts the mode %s alone',
    (mode) => {
      expect(resolveRenderIsolation(mode)).toEqual({
        mode,
        spares: 2,
        idleMinutes: 15,
      });
    },
  );

  it.each([
    [{ mode: 'fresh', spares: 0 }, 'fresh', 0],
    [{ mode: 'fresh', spares: 1 }, 'fresh', 1],
    [{ mode: 'auto', spares: 2 }, 'auto', 2],
    [{ spares: 1 }, 'auto', 1],
    [{ mode: 'shared' }, 'shared', 2],
    [{}, 'auto', 2],
  ] as const)('reads the settings %j', (value, mode, spares) => {
    expect(resolveRenderIsolation(value)).toEqual({
      mode,
      spares,
      idleMinutes: 15,
    });
  });

  it.each([
    'Fresh',
    'AUTO',
    'shared ',
    '',
    'toString',
    '__proto__',
    null,
    0,
    true,
    ['fresh'],
    [],
  ])('refuses the mode %j', (value) => {
    expect(() => resolveRenderIsolation(value)).toThrow(
      `renderIsolation must be "fresh", "shared" or "auto", not ${JSON.stringify(value)}`,
    );
  });

  it.each([-1, 3, 1.5, '1', null, true, [], 'two'])(
    'refuses the spares %j',
    (spares) => {
      expect(() => resolveRenderIsolation({ mode: 'fresh', spares })).toThrow(
        `renderIsolation.spares must be 0, 1 or 2, not ${JSON.stringify(spares)}`,
      );
    },
  );

  it('refuses a mode inside the object that is not one', () => {
    expect(() => resolveRenderIsolation({ mode: 'always' })).toThrow(
      'renderIsolation must be "fresh", "shared" or "auto", not "always"',
    );
  });

  it.each(['spare', 'Mode', '__proto__', 'constructor', 'toString'])(
    'refuses the key %s that is no setting',
    (key) => {
      const value = JSON.parse(`{"mode":"fresh","${key}":1}`);
      expect(() => resolveRenderIsolation(value)).toThrow(
        `renderIsolation has no setting "${key}": use "mode", "spares" and "idleMinutes"`,
      );
    },
  );

  it('does not take mode or spares from the prototype', () => {
    const value = Object.create({ mode: 'fresh', spares: 0 });
    expect(resolveRenderIsolation(value)).toEqual({
      mode: 'auto',
      spares: 2,
      idleMinutes: 15,
    });
  });

  it.each([
    [1, 1],
    [0.5, 0.5],
    [15, 15],
    [1440, 1440],
  ])('takes idleMinutes %j', (idleMinutes, expected) => {
    expect(resolveRenderIsolation({ idleMinutes })).toEqual({
      mode: 'auto',
      spares: 2,
      idleMinutes: expected,
    });
  });

  it.each([
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '15',
    null,
    true,
    [],
    {},
  ])('refuses idleMinutes %j', (idleMinutes) => {
    expect(() => resolveRenderIsolation({ idleMinutes })).toThrow(
      `renderIsolation.idleMinutes must be a number above 0, not ${JSON.stringify(idleMinutes)}`,
    );
  });
});
