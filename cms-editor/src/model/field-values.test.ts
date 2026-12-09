import { describe, expect, it } from 'vitest';
import {
  dataOf,
  fieldPathOf,
  isEmptyValue,
  isMarkdown,
  jsonTextOf,
  messagesOf,
  otherKeysOf,
  parseJsonText,
} from './field-values.ts';

describe('isMarkdown and fieldPathOf: where a field sits in the draft', () => {
  it.each<[string, boolean]>([
    ['md', true],
    ['mdx', true],
    ['json', false],
    ['yaml', false],
    ['toml', false],
    ['other', false],
    ['MD', false],
  ])('takes the format %s as Markdown: %s', (format, markdown) => {
    expect(isMarkdown(format)).toBe(markdown);
  });

  it('keeps the fields of a Markdown document in data, and a json field at its key', () => {
    expect(fieldPathOf(true, 'title')).toStrictEqual(['data', 'title']);
    expect(fieldPathOf(false, 'title')).toStrictEqual(['title']);
  });

  it('gives the whole file (no key) the empty path, which is the whole value', () => {
    expect(fieldPathOf(true, undefined)).toStrictEqual([]);
    expect(fieldPathOf(false, undefined)).toStrictEqual([]);
  });

  it('gives a field with the empty key its own path, apart from the whole file (3.5d)', () => {
    expect(fieldPathOf(false, '')).toStrictEqual(['']);
    expect(fieldPathOf(true, '')).toStrictEqual(['data', '']);
  });

  it('keeps a key with a dot as one key', () => {
    expect(fieldPathOf(false, 'a.b')).toStrictEqual(['a.b']);
  });
});

describe('dataOf and otherKeysOf: the keys the schema does not name', () => {
  it('reads the data of a Markdown value, and the value of any other', () => {
    expect(dataOf(true, { data: { title: 'a' }, body: 'x' })).toStrictEqual({
      title: 'a',
    });
    expect(dataOf(false, { title: 'a' })).toStrictEqual({ title: 'a' });
  });

  it('reads no data from a Markdown value without an object', () => {
    expect(dataOf(true, 'text')).toBeUndefined();
    expect(dataOf(true, { body: 'x' })).toBeUndefined();
  });

  it('lists the keys the schema does not name, in the data order', () => {
    expect(
      otherKeysOf({ b: 1, title: 'x', a: 2 }, new Set(['title'])),
    ).toStrictEqual(['b', 'a']);
  });

  it('lists nothing for data that is not an object, or when the schema names every key', () => {
    expect(otherKeysOf('x', new Set())).toStrictEqual([]);
    expect(otherKeysOf(undefined, new Set())).toStrictEqual([]);
    expect(otherKeysOf([1, 2], new Set())).toStrictEqual([]);
    expect(otherKeysOf({ title: 'x' }, new Set(['title']))).toStrictEqual([]);
  });

  it('keeps a key named __proto__ or constructor as a key of its own', () => {
    const data = JSON.parse('{"__proto__": 1, "constructor": 2}') as unknown;
    expect(otherKeysOf(data, new Set())).toStrictEqual([
      '__proto__',
      'constructor',
    ]);
  });
});

describe('isEmptyValue: the empty check of a required field', () => {
  it.each<[string, unknown, boolean]>([
    ['nothing', undefined, true],
    ['null', null, true],
    ['the empty text', '', true],
    ['a space', ' ', false],
    ['zero', 0, false],
    ['false', false, false],
    ['an empty list', [], false],
    ['an empty object', {}, false],
  ])('treats %s as empty: %s', (_name, value, empty) => {
    expect(isEmptyValue(value)).toBe(empty);
  });
});

describe('jsonTextOf and parseJsonText: a json field', () => {
  it('writes the value pretty-printed, and an absent value as the empty text', () => {
    expect(jsonTextOf({ a: [1] })).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(jsonTextOf(undefined)).toBe('');
    expect(jsonTextOf(null)).toBe('null');
  });

  it('parses valid text to its value, which may be any json', () => {
    expect(parseJsonText('[1, "a"]')).toStrictEqual({
      ok: true,
      value: [1, 'a'],
    });
    expect(parseJsonText('null')).toStrictEqual({ ok: true, value: null });
  });

  it('reports the parser message for text that is not json', () => {
    const result = parseJsonText('{"a":');
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('the text is not json');
    expect(result.message.length).toBeGreaterThan(0);
  });

  it('reports an empty text as not json', () => {
    expect(parseJsonText('').ok).toBe(false);
  });
});

describe('messagesOf: the 422 messages of a document', () => {
  const errors = [
    { key: 'blog/a', path: ['title'], message: 'Too short' },
    { key: 'blog/a', path: ['title'], message: 'Second' },
    { key: 'blog/a', path: ['tags', 2, 'name'], message: 'Not a string' },
    { key: 'blog/a', path: [], message: 'Whole document' },
    { key: 'blog/b', path: ['title'], message: 'Other document' },
  ];

  it('maps each field to the first message that names it, and the whole document to undefined', () => {
    expect([...messagesOf(errors, 'blog/a')]).toStrictEqual([
      ['title', 'Too short'],
      ['tags', 'Not a string'],
      [undefined, 'Whole document'],
    ]);
  });

  it('keeps a field with the empty key apart from the whole document (3.5d)', () => {
    const messages = messagesOf(
      [
        { key: 'blog/a', path: [''], message: 'Empty key' },
        { key: 'blog/a', path: [], message: 'Whole file' },
      ],
      'blog/a',
    );
    expect(messages.get('')).toBe('Empty key');
    expect(messages.get(undefined)).toBe('Whole file');
    expect(messages.size).toBe(2);
  });

  it('takes only the errors of the document asked for', () => {
    expect([...messagesOf(errors, 'blog/b')]).toStrictEqual([
      ['title', 'Other document'],
    ]);
    expect(messagesOf(errors, 'blog/c').size).toBe(0);
  });

  it('keeps a field named __proto__ or constructor apart from the prototype', () => {
    const messages = messagesOf(
      [
        { key: 'k', path: ['__proto__'], message: 'proto' },
        { key: 'k', path: ['constructor'], message: 'ctor' },
      ],
      'k',
    );
    expect(messages.get('__proto__')).toBe('proto');
    expect(messages.get('constructor')).toBe('ctor');
    expect(messages.get('toString')).toBeUndefined();
  });
});
