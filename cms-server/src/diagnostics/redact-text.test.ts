import { describe, expect, it } from 'vitest';
import { redactText } from './redact-text.ts';

describe('redactText', () => {
  it('leaves a text with no secret and no URL as it is', () => {
    expect(redactText('plain text: 403', [])).toBe('plain text: 403');
  });

  it('masks each occurrence of a known secret, the longest first, so a longer one is masked whole', () => {
    expect(redactText('x abcdef y abc z', ['abc', 'abcdef'])).toBe(
      'x *** y *** z',
    );
  });

  it('ignores an empty secret, which occurs in every text', () => {
    expect(redactText('unchanged', [''])).toBe('unchanged');
  });

  it('removes the user info, the query and the fragment of a URL', () => {
    expect(redactText('see https://u:p@h/r?q=1#f now', [])).toBe(
      'see https://h/r now',
    );
  });

  it('keeps an at sign that is part of the path, after the host', () => {
    expect(redactText('see https://h/r@x now', [])).toBe(
      'see https://h/r@x now',
    );
  });

  it('keeps an apostrophe inside a URL, so the whole query goes', () => {
    expect(redactText("'https://h/r?t=a'b': 403", [])).toBe(
      "'https://h/r': 403",
    );
  });

  it('removes a query whose value ends in punctuation, so no part of the value shows', () => {
    expect(redactText("fatal: 'https://h/r?t=ab.,;': 403", [])).toBe(
      "fatal: 'https://h/r': 403",
    );
  });

  it('keeps the sentence punctuation that follows a URL with a space', () => {
    expect(
      redactText('see https://h/r?t=abc. Next (https://h/s?k=1) end.', []),
    ).toBe('see https://h/r. Next (https://h/s) end.');
  });

  it('removes each occurrence of the remote query, even where no URL token holds it', () => {
    expect(redactText('https://h/r?t=.,; 403 and ?t=.,;', [], ['?t=.,;'])).toBe(
      'https://h/r 403 and ',
    );
  });

  it('removes each occurrence of the remote fragment, with its punctuation value', () => {
    expect(redactText('fetch https://h/r#.,; 403', [], ['#.,;'])).toBe(
      'fetch https://h/r 403',
    );
  });

  it('masks a known secret that is itself a URL with a query, as one value', () => {
    expect(
      redactText('fetch https://h.example/x?k=sekret-value failed', [
        'https://h.example/x?k=sekret-value',
      ]),
    ).toBe('fetch *** failed');
  });

  it('still removes the query when a secret is the scheme of the same URL', () => {
    expect(redactText('https://h/r?t=abc', ['https'])).toBe('***://h/r');
  });

  it('removes a secret inside the user info without leaving the user info', () => {
    expect(redactText('https://alice:pw1234@h/r', ['alice', 'pw1234'])).toBe(
      'https://h/r',
    );
  });

  it('removes a secret that sits in a query, with the query', () => {
    expect(redactText('https://h/r?token=zz9999', ['zz9999'])).toBe(
      'https://h/r',
    );
  });

  it('masks a secret that runs from a URL path into its query', () => {
    expect(redactText('go https://h/r?k=v9999 now', ['r?k=v9999'])).toBe(
      'go https://h/*** now',
    );
  });
});
