import { describe, expect, it } from 'vitest';
import {
  isDraftMessage,
  isImagePlaceholderLimit,
  isPageMessage,
  PROTOCOL_VERSION,
  protocolMismatch,
} from './index.ts';

describe('the image placeholder limit (3.4f)', () => {
  it.each([
    ['image-placeholder', true],
    ['image-placeholder: landing/product', false],
    ['image-placeholder:', false],
    ['image-placeholders', false],
    ['image-placeholder-x', false],
    ['mdx-body', false],
    ['', false],
  ])('recognizes %j as the placeholder limit: %s', (limit, expected) => {
    expect(isImagePlaceholderLimit(limit)).toBe(expected);
  });
});

describe('isDraftMessage', () => {
  it('accepts a draft with documents and media', () => {
    expect(
      isDraftMessage({ type: 'preview:draft', documents: {}, media: {} }),
    ).toBe(true);
    expect(
      isDraftMessage({
        type: 'preview:draft',
        documents: { 'blog/a': null, 'data:x.json': { a: 1 } },
        media: { 'a.png': {} },
      }),
    ).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', 'preview:draft'],
    ['another type', { type: 'preview:ready', path: '/' }],
    ['a v1 draft', { type: 'preview:draft', region: 'blocks', props: {} }],
    ['documents missing', { type: 'preview:draft', media: {} }],
    [
      'documents as an array',
      { type: 'preview:draft', documents: [], media: {} },
    ],
    ['documents null', { type: 'preview:draft', documents: null, media: {} }],
    ['media missing', { type: 'preview:draft', documents: {} }],
    ['media as a string', { type: 'preview:draft', documents: {}, media: 'x' }],
  ])('rejects %s', (_, data) => {
    expect(isDraftMessage(data)).toBe(false);
  });
});

describe('isPageMessage', () => {
  it.each([
    { type: 'preview:ready', path: '/blog' },
    {
      type: 'preview:rendered',
      path: '/blog',
      documents: ['blog/a'],
      limits: ['mdx-body'],
      renderMs: 0.3,
    },
    { type: 'preview:error', path: '/blog', status: 500, message: 'x' },
    {
      type: 'preview:error',
      path: '/blog',
      status: 422,
      message: 'x',
      errors: [{ key: 'a/b', path: ['t'], message: 'm' }],
    },
  ])('accepts $type', (message) => {
    expect(isPageMessage(message)).toBe(true);
  });

  it('accepts an answer that echoes its draft id, and one that does not (3.5d)', () => {
    expect(
      isPageMessage({
        type: 'preview:rendered',
        path: '/blog',
        documents: [],
        limits: [],
        renderMs: 1,
        draftId: 4,
      }),
    ).toBe(true);
    expect(
      isPageMessage({
        type: 'preview:error',
        path: '/blog',
        status: 500,
        message: 'x',
        draftId: 4,
      }),
    ).toBe(true);
    expect(
      isPageMessage({
        type: 'preview:error',
        path: '/blog',
        status: 500,
        message: 'x',
      }),
    ).toBe(true);
  });

  it.each([
    [
      'a rendered answer whose draft id is not a number',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: [],
        renderMs: 1,
        draftId: '4',
      },
    ],
    [
      'an error answer whose draft id is not a number',
      {
        type: 'preview:error',
        path: '/',
        status: 500,
        message: 'x',
        draftId: null,
      },
    ],
  ])('rejects %s (3.5d)', (_, message) => {
    expect(isPageMessage(message)).toBe(false);
  });

  it('accepts a render from a bundle that sends no placeholders, as an editor of this version reads it (3.5d)', () => {
    expect(
      isPageMessage({
        type: 'preview:rendered',
        path: '/blog',
        documents: ['blog/a'],
        limits: ['image-placeholder'],
        renderMs: 1,
      }),
    ).toBe(true);
  });

  it('accepts a render with placeholders, and ignores a key it does not know: an older editor does not reject it (3.5d)', () => {
    expect(
      isPageMessage({
        type: 'preview:rendered',
        path: '/blog',
        documents: [],
        limits: ['image-placeholder'],
        placeholders: [{ src: '' }],
        someLaterKey: { anything: true },
        renderMs: 1,
      }),
    ).toBe(true);
  });

  it.each([
    ['null', null],
    [
      'a draft (wrong direction)',
      { type: 'preview:draft', documents: {}, media: {} },
    ],
    ['ready without a path', { type: 'preview:ready' }],
    ['a v1 ready', { type: 'preview:ready', regions: ['blocks'] }],
    [
      'rendered without documents',
      { type: 'preview:rendered', path: '/', limits: [], renderMs: 1 },
    ],
    [
      'rendered with a null limit',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: [null],
        renderMs: 1,
      },
    ],
    [
      'rendered with a limit that is not a string',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: ['image-placeholder', 7],
        renderMs: 1,
      },
    ],
    [
      'rendered with placeholders that are not a list',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: [],
        placeholders: 'x',
        renderMs: 1,
      },
    ],
    [
      'rendered with a placeholder that has no src',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: [],
        placeholders: [{ url: '/a.png' }],
        renderMs: 1,
      },
    ],
    [
      'rendered without limits',
      { type: 'preview:rendered', path: '/', documents: [], renderMs: 1 },
    ],
    [
      'rendered with a text renderMs',
      {
        type: 'preview:rendered',
        path: '/',
        documents: [],
        limits: [],
        renderMs: 'fast',
      },
    ],
    [
      'an error without status',
      { type: 'preview:error', path: '/', message: 'x' },
    ],
    [
      'an error with errors that is not a list',
      {
        type: 'preview:error',
        path: '/',
        status: 422,
        message: 'x',
        errors: 'no',
      },
    ],
    ['an unknown type', { type: 'pageNavigation', path: '/' }],
  ])('rejects %s', (_, data) => {
    expect(isPageMessage(data)).toBe(false);
  });
});

describe('protocol version', () => {
  it('the guards accept a message with or without protocol', () => {
    expect(
      isDraftMessage({
        type: 'preview:draft',
        protocol: PROTOCOL_VERSION,
        documents: {},
        media: {},
      }),
    ).toBe(true);
    expect(
      isDraftMessage({ type: 'preview:draft', documents: {}, media: {} }),
    ).toBe(true);
    expect(
      isPageMessage({ type: 'preview:ready', path: '/', protocol: 1 }),
    ).toBe(true);
    expect(isPageMessage({ type: 'preview:ready', path: '/' })).toBe(true);
  });

  it('accepts the current protocol version', () => {
    expect(protocolMismatch({ protocol: PROTOCOL_VERSION })).toBeNull();
  });

  it.each([
    ['a different version', { protocol: 1 }, '1'],
    ['a missing version', {}, 'none'],
    ['a non-string version', { protocol: false }, 'false'],
    ['an empty version', { protocol: '' }, ''],
  ])('reports %s as a mismatch', (_case, message, sent) => {
    expect(protocolMismatch(message)).toBe(
      `protocol mismatch: this side speaks ${PROTOCOL_VERSION}, the other sent ${sent}; rebuild the preview bundle or update the editor`,
    );
  });
});
