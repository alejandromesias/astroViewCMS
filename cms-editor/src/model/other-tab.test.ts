import { describe, expect, it } from 'vitest';
import { editedInAnotherTab } from './other-tab.ts';

describe('editedInAnotherTab', () => {
  it('returns the dirty document whose draft key the storage event names', () => {
    expect(
      editedInAnotherTab({ key: 'avc:v1:acme:a' }, 'acme', ['a', 'b']),
    ).toBe('a');
  });

  it('returns undefined when the document the event names is not dirty here', () => {
    expect(
      editedInAnotherTab({ key: 'avc:v1:acme:a' }, 'acme', []),
    ).toBeUndefined();
    expect(
      editedInAnotherTab({ key: 'avc:v1:acme:a' }, 'acme', ['b']),
    ).toBeUndefined();
  });

  it.each([
    ['another site', 'avc:v1:other:a'],
    ['a site whose name starts with this one', 'avc:v1:acme2:a'],
    ['another document', 'avc:v1:acme:b'],
    ['another format version', 'avc:v2:acme:a'],
    ['a key that is not a draft', 'something-else'],
  ])('ignores an event for %s', (_label: string, key: string) => {
    expect(editedInAnotherTab({ key }, 'acme', ['a'])).toBeUndefined();
  });

  it('ignores a clear of the whole storage (a null key)', () => {
    expect(editedInAnotherTab({ key: null }, 'acme', ['a'])).toBeUndefined();
  });

  it('matches a document key with colons as a whole, not by a prefix', () => {
    expect(
      editedInAnotherTab({ key: 'avc:v1:acme:x:y' }, 'acme', ['x:y']),
    ).toBe('x:y');
    expect(
      editedInAnotherTab({ key: 'avc:v1:acme:x:y' }, 'acme', ['x']),
    ).toBeUndefined();
  });
});
