import { describe, expect, it } from 'vitest';
import { numberOf, timeOf } from './format.ts';

describe('numberOf', () => {
  it('groups the thousands in the locale form', () => {
    expect(numberOf(1234)).toBe('1,234');
    expect(numberOf(1234, 'de')).toBe('1.234');
  });

  it('keeps zero and fractions as the locale writes them', () => {
    expect(numberOf(0)).toBe('0');
    expect(numberOf(2.5)).toBe('2.5');
  });
});

describe('timeOf', () => {
  it('formats an ISO date as hours, minutes and seconds in the given time zone', () => {
    expect(timeOf('2026-12-06T10:05:09Z', 'UTC')).toBe('10:05:09');
    expect(timeOf('2026-12-06T10:05:09Z', 'Asia/Tokyo')).toBe('19:05:09');
  });

  it('returns a text that is not a date as it is', () => {
    expect(timeOf('not a date')).toBe('not a date');
    expect(timeOf('')).toBe('');
  });
});
