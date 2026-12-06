import { describe, expect, it } from 'vitest';
import { partitionStoredDrafts } from './missing-documents.ts';

const draft = (documentKey: string) => ({
  documentKey,
  baseRevision: 'r1',
  value: { documentKey },
});

describe('partitionStoredDrafts', () => {
  it('splits drafts by whether their document is in the list, keeping the input order', () => {
    const drafts = [draft('a'), draft('gone'), draft('b')];
    const result = partitionStoredDrafts(drafts, ['b', 'a']);
    expect(result.present).toHaveLength(2);
    expect(result.present[0]).toBe(drafts[0]);
    expect(result.present[1]).toBe(drafts[2]);
    expect(result.missing).toHaveLength(1);
    expect(result.missing[0]).toBe(drafts[1]);
  });

  it('makes every draft missing when the document list is empty', () => {
    const drafts = [draft('a'), draft('b')];
    expect(partitionStoredDrafts(drafts, [])).toStrictEqual({
      present: [],
      missing: drafts,
    });
  });

  it('gives two empty lists for no drafts', () => {
    expect(partitionStoredDrafts([], ['a'])).toStrictEqual({
      present: [],
      missing: [],
    });
  });

  it('matches a document key named __proto__ or constructor as a key', () => {
    const drafts = [draft('__proto__'), draft('constructor')];
    const result = partitionStoredDrafts(drafts, new Set(['__proto__']));
    expect(result.present).toStrictEqual([draft('__proto__')]);
    expect(result.missing).toStrictEqual([draft('constructor')]);
  });
});
