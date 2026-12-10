import type { FieldError } from 'preview-protocol';
import { describe, expect, it } from 'vitest';
import { errorTreeOf, messageOf, signatureOf } from './field-errors.ts';

describe('errorTreeOf: a path names the node it walks to (WORKPLAN 3.4e)', () => {
  it('maps a path to a field of a list item, through a group of that item', () => {
    const errors: FieldError[] = [
      {
        key: 'landing',
        path: ['blocks', 2, 'plans', 0, 'price_yearly'],
        message: 'Not a number',
      },
    ];
    const tree = errorTreeOf(errors, 'landing');
    expect(
      tree.within
        .get('blocks')
        ?.within.get(2)
        ?.within.get('plans')
        ?.within.get(0)
        ?.within.get('price_yearly')?.message,
    ).toBe('Not a number');
    expect(tree.within.get('blocks')?.within.get(2)?.message).toBeUndefined();
  });

  it('maps a path to a child of a group', () => {
    const errors: FieldError[] = [
      { key: 'blog/a', path: ['seo', 'description'], message: 'Too long' },
    ];
    const tree = errorTreeOf(errors, 'blog/a');
    expect(tree.within.get('seo')?.within.get('description')?.message).toBe(
      'Too long',
    );
    expect(tree.within.get('seo')?.message).toBeUndefined();
  });

  it('names the list when the path ends in a list index, since an item has no field of its own', () => {
    const errors: FieldError[] = [
      { key: 'landing', path: ['blocks', 2], message: 'Not a block' },
      { key: 'landing', path: ['blocks', 3, 'tags', 1], message: 'Not a tag' },
    ];
    const tree = errorTreeOf(errors, 'landing');
    expect(tree.within.get('blocks')?.message).toBe('Not a block');
    expect(tree.within.get('blocks')?.within.has(2)).toBe(false);
    const tags = tree.within.get('blocks')?.within.get(3)?.within.get('tags');
    expect(tags?.message).toBe('Not a tag');
    expect(tags?.within.has(1)).toBe(false);
  });

  it('keeps the first message of a path', () => {
    const errors: FieldError[] = [
      { key: 'blog/a', path: ['title'], message: 'Too short' },
      { key: 'blog/a', path: ['title'], message: 'Second' },
    ];
    expect(errorTreeOf(errors, 'blog/a').within.get('title')?.message).toBe(
      'Too short',
    );
  });

  it('takes only the errors of the document asked for', () => {
    const errors: FieldError[] = [
      { key: 'blog/b', path: ['title'], message: 'Other document' },
    ];
    expect(errorTreeOf(errors, 'blog/a').within.size).toBe(0);
    expect(errorTreeOf(errors, 'blog/a').message).toBeUndefined();
  });

  it('names the whole document with a path of no segments', () => {
    const errors: FieldError[] = [
      { key: 'blog/a', path: [], message: 'Whole' },
    ];
    expect(errorTreeOf(errors, 'blog/a').message).toBe('Whole');
  });

  it('keeps the empty key, __proto__ and constructor apart from one another and from the prototype', () => {
    const errors: FieldError[] = [
      { key: 'k', path: [''], message: 'empty' },
      { key: 'k', path: ['__proto__'], message: 'proto' },
      { key: 'k', path: ['constructor'], message: 'ctor' },
    ];
    const tree = errorTreeOf(errors, 'k');
    expect(tree.within.get('')?.message).toBe('empty');
    expect(tree.within.get('__proto__')?.message).toBe('proto');
    expect(tree.within.get('constructor')?.message).toBe('ctor');
    expect(tree.within.get('toString')).toBeUndefined();
    expect(tree.within.size).toBe(3);
  });
});

describe('messageOf: a field shows its own message, else what none of the children it shows takes (3.4e)', () => {
  it('shows its own message before any message inside it', () => {
    const errors: FieldError[] = [
      { key: 'k', path: ['seo'], message: 'Own' },
      { key: 'k', path: ['seo', 'title'], message: 'Inner' },
    ];
    const tree = errorTreeOf(errors, 'k');
    expect(messageOf(tree.within.get('seo'), [])).toBe('Own');
  });

  it('shows a message inside a field on the field when no child it shows takes it', () => {
    const errors: FieldError[] = [
      { key: 'k', path: ['seo', 'description'], message: 'Too long' },
    ];
    const seo = errorTreeOf(errors, 'k').within.get('seo');
    expect(messageOf(seo, [])).toBe('Too long');
    expect(messageOf(seo, ['description'])).toBeUndefined();
  });

  it('shows on a list the message of an item that none of its shown rows takes', () => {
    const errors: FieldError[] = [
      { key: 'k', path: ['blocks', 2, 'title'], message: 'Bad title' },
    ];
    const blocks = errorTreeOf(errors, 'k').within.get('blocks');
    expect(messageOf(blocks, [0, 1])).toBe('Bad title');
    expect(messageOf(blocks, [0, 1, 2])).toBeUndefined();
  });

  it('shows a message that no child of a group places on the group, not on nothing', () => {
    const errors: FieldError[] = [
      { key: 'k', path: ['seo', 'unknown'], message: 'Unknown key' },
    ];
    const seo = errorTreeOf(errors, 'k').within.get('seo');
    expect(messageOf(seo, ['description'])).toBe('Unknown key');
  });

  it('shows nothing for a field with no messages', () => {
    expect(messageOf(undefined, [])).toBeUndefined();
  });
});

describe('signatureOf: each path and message keeps its boundaries (WORKPLAN 3.4g)', () => {
  it('gives one message that looks like two errors a different signature from those two errors', () => {
    const two: FieldError[] = [
      { key: 'k', path: ['name'], message: 'Invalid input' },
      { key: 'k', path: ['first name'], message: 'Invalid input' },
    ];
    const one: FieldError[] = [
      {
        key: 'k',
        path: ['name'],
        message: 'Invalid input\n["first name"]=Invalid input',
      },
    ];
    expect(signatureOf(errorTreeOf(two, 'k'))).toBe(
      JSON.stringify([
        [['name'], 'Invalid input'],
        [['first name'], 'Invalid input'],
      ]),
    );
    expect(signatureOf(errorTreeOf(one, 'k'))).toBe(
      JSON.stringify([
        [['name'], 'Invalid input\n["first name"]=Invalid input'],
      ]),
    );
  });

  it('is empty when the tree has no message, so that no 422 reads as a result', () => {
    expect(signatureOf(undefined)).toBe('');
    expect(signatureOf(errorTreeOf([], 'k'))).toBe('');
  });
});
