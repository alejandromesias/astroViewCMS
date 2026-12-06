import { describe, expect, it } from 'vitest';
import { errorResponse, firstLine, PoolError } from './errors.ts';

describe('firstLine', () => {
  it('is the first line of an error message, trimmed', () => {
    expect(firstLine(new Error('  boom\n    at x (file.js:1:1)\nmore'))).toBe(
      'boom',
    );
  });

  it('reads a string and a non-error value', () => {
    expect(firstLine('plain\ntext')).toBe('plain');
    expect(firstLine(42)).toBe('42');
  });

  it('is empty for an empty message', () => {
    expect(firstLine(new Error(''))).toBe('');
  });
});

describe('errorResponse', () => {
  it.each([
    ['superseded', 409],
    ['render-timeout', 504],
    ['render-worker-failed', 503],
  ] as const)(
    'answers %s with status %i and the code in the body',
    async (code, status) => {
      const response = errorResponse(new PoolError(code, `text of ${code}`));
      expect(response.status).toBe(status);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('retry-after')).toBeNull();
      expect(await response.json()).toEqual({
        error: code,
        code,
        message: `text of ${code}`,
      });
    },
  );

  it('adds Retry-After in seconds for a backing-off worker', () => {
    const response = errorResponse(
      new PoolError('render-worker-failed', 'import failed', 4),
    );
    expect(response.headers.get('retry-after')).toBe('4');
  });

  it('keeps a Retry-After of 0', () => {
    const response = errorResponse(
      new PoolError('render-worker-failed', 'x', 0),
    );
    expect(response.headers.get('retry-after')).toBe('0');
  });
});

describe('PoolError', () => {
  it('carries its code and retry hint', () => {
    const error = new PoolError('render-timeout', 'slow', 7);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('PoolError');
    expect(error.code).toBe('render-timeout');
    expect(error.message).toBe('slow');
    expect(error.retryAfterSeconds).toBe(7);
  });

  it('has no retry hint by default', () => {
    expect(new PoolError('superseded', 'x').retryAfterSeconds).toBeUndefined();
  });
});
