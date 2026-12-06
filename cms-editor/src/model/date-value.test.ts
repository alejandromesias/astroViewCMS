import { describe, expect, it } from 'vitest';
import { dateInputOf, dateValueOf } from './date-value.ts';

describe('dateInputOf: the input a stored value shows (WORKPLAN 3.4a)', () => {
  it.each<[string, unknown, { type: string; input: string }]>([
    ['a date-only value', '2025-04-04', { type: 'date', input: '2025-04-04' }],
    [
      'a date-time with Z, shown without its zone',
      '2025-04-04T05:00:00Z',
      { type: 'datetime-local', input: '2025-04-04T05:00:00' },
    ],
    [
      'a date-time without seconds',
      '2025-04-04T05:00Z',
      { type: 'datetime-local', input: '2025-04-04T05:00' },
    ],
    [
      'a date-time with milliseconds and an offset',
      '2025-04-04T05:00:00.123+02:00',
      { type: 'datetime-local', input: '2025-04-04T05:00:00' },
    ],
  ])('gives %s its input', (_name, value, expected) => {
    expect(dateInputOf(value, false)).toStrictEqual(expected);
  });

  it.each<[string, unknown, boolean, { type: string; input: string }]>([
    ['no value, a date schema', undefined, false, { type: 'date', input: '' }],
    [
      'no value, a date-time schema',
      undefined,
      true,
      { type: 'datetime-local', input: '' },
    ],
    ['a number, a date schema', 3, false, { type: 'date', input: '' }],
    [
      'text that is not a date, a date-time schema',
      'soon',
      true,
      { type: 'datetime-local', input: '' },
    ],
  ])('gives an empty input for %s', (_name, value, dateTime, expected) => {
    expect(dateInputOf(value, dateTime)).toStrictEqual(expected);
  });
});

describe('dateValueOf: a date keeps the form of the value it replaces (WORKPLAN 3.4a)', () => {
  it('writes a cleared input as null, whatever the value was', () => {
    expect(dateValueOf('', '2025-04-04', false)).toBeNull();
    expect(dateValueOf('', '2025-04-04T05:00:00Z', true)).toBeNull();
    expect(dateValueOf('', undefined, false)).toBeNull();
  });

  it('keeps a date-only value date-only', () => {
    expect(dateValueOf('2026-01-02', '2025-04-04', false)).toBe('2026-01-02');
  });

  it('keeps the time and the Z of a date-time value', () => {
    expect(
      dateValueOf('2026-01-02T05:00:00', '2025-04-04T05:00:00Z', false),
    ).toBe('2026-01-02T05:00:00Z');
  });

  it('keeps the offset and the milliseconds of a date-time, and adds the seconds the fraction needs', () => {
    expect(
      dateValueOf('2026-01-02T06:30', '2025-04-04T05:00:00.123+02:00', false),
    ).toBe('2026-01-02T06:30:00.123+02:00');
  });

  it('keeps the seconds of a date-time whose input dropped them (a browser drops zero seconds)', () => {
    expect(dateValueOf('2026-01-02T05:00', '2025-04-04T05:00:00Z', false)).toBe(
      '2026-01-02T05:00:00Z',
    );
  });

  it('keeps a date-time without zone or fraction as it is written', () => {
    expect(dateValueOf('2026-01-02T06:30:10', '2025-04-04T05:00Z', false)).toBe(
      '2026-01-02T06:30:10Z',
    );
    expect(
      dateValueOf('2026-01-02T06:30:10', '2025-04-04T05:00:00', false),
    ).toBe('2026-01-02T06:30:10');
  });

  it('gives a new date the date-only form unless the schema asks for a date-time', () => {
    expect(dateValueOf('2026-01-02', undefined, false)).toBe('2026-01-02');
  });

  it('gives a new date-time an ISO string with Z, at the local time the input names', () => {
    const at = new Date('2026-01-02T10:00').toISOString();
    expect(dateValueOf('2026-01-02T10:00', undefined, true)).toBe(at);
    expect(at.endsWith('Z')).toBe(true);
  });

  it('gives a new date-time at midnight when the input has no time', () => {
    expect(dateValueOf('2026-01-02', undefined, true)).toBe(
      new Date('2026-01-02T00:00').toISOString(),
    );
  });

  it('writes a date alone when the stored value is a date alone, even for a date-time field', () => {
    expect(dateValueOf('2026-01-02T06:30', '2025-04-04', true)).toBe(
      '2026-01-02',
    );
  });

  it('writes no seconds when the stored value has none', () => {
    expect(dateValueOf('2026-01-02T06:30', '2025-04-04T05:00Z', true)).toBe(
      '2026-01-02T06:30Z',
    );
  });

  it('writes the seconds that a stored fraction implies', () => {
    expect(dateValueOf('2026-01-02T06:30', '2025-04-04T05:00.5Z', true)).toBe(
      '2026-01-02T06:30:00.5Z',
    );
  });

  it('refuses an input that is not a date, and a date-time that does not exist', () => {
    expect(dateValueOf('soon', '2025-04-04', false)).toBeUndefined();
    expect(dateValueOf('2026-13-45T10:00', undefined, true)).toBeUndefined();
  });
});
