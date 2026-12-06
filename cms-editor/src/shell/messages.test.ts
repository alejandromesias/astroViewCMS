import { describe, expect, it } from 'vitest';
import { en } from '../strings/en.ts';
import { messageOf, renderFailureText } from './messages.ts';

describe('messageOf', () => {
  it('reads the message of a JSON answer', () => {
    expect(
      messageOf('{"error":"x","code":"x","message":"the render broke"}'),
    ).toBe('the render broke');
  });

  it('returns the body, trimmed, when it is not JSON or has no message', () => {
    expect(messageOf('  plain text \n')).toBe('plain text');
    expect(messageOf('{"error":"x"}')).toBe('{"error":"x"}');
    expect(messageOf('{"message":5}')).toBe('{"message":5}');
    expect(messageOf('null')).toBe('null');
    expect(messageOf('"text"')).toBe('"text"');
  });
});

describe('renderFailureText', () => {
  it('says a timeout (504) in one sentence', () => {
    expect(renderFailureText(en, '/blog', 504, '{"message":"slow"}')).toBe(
      en.renderTimeout,
    );
  });

  it('gives the first line of a worker that failed to load (503)', () => {
    expect(
      renderFailureText(en, '/blog', 503, '{"message":"TypeError: x\\nat y"}'),
    ).toBe("The site's code did not load: TypeError: x");
    expect(renderFailureText(en, '/blog', 503, 'first\nsecond')).toBe(
      "The site's code did not load: first",
    );
  });

  it('names the page and the message for any other failure', () => {
    expect(renderFailureText(en, '/blog', 500, '{"message":"bad input"}')).toBe(
      'Could not render /blog: bad input',
    );
  });
});
