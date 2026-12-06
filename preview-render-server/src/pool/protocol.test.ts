import { describe, expect, it } from 'vitest';
import { isFromWorker, WORKER_KEY_HEADER } from './protocol.ts';

const reply = {
  type: 'reply',
  id: 3,
  status: 200,
  headers: { 'content-type': 'text/plain' },
  body: new Uint8Array([1, 2]),
};

describe('isFromWorker', () => {
  it.each([
    ['ready', { type: 'ready' }],
    ['failed', { type: 'failed', message: 'import failed' }],
    ['failed with an empty message', { type: 'failed', message: '' }],
    ['a reply', reply],
    ['a reply with no headers set', { ...reply, headers: {} }],
    ['a reply with an empty body', { ...reply, body: new Uint8Array() }],
    ['a reply with id 0', { ...reply, id: 0 }],
    ['warmed', { type: 'warmed', id: 4, status: 204 }],
    ['warmed with id 0 and status 0', { type: 'warmed', id: 0, status: 0 }],
  ])('accepts %s', (_name, message) => {
    expect(isFromWorker(message)).toBe(true);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'ready'],
    ['a number', 1],
    ['an array', [{ type: 'ready' }]],
    ['no type', {}],
    ['an unknown type', { type: 'close' }],
    ['a type that is not text', { type: 1 }],
    ['failed without a message', { type: 'failed' }],
    ['failed with a message that is not text', { type: 'failed', message: 1 }],
    ['a reply without an id', { ...reply, id: undefined }],
    ['a reply with an id as text', { ...reply, id: '3' }],
    ['a reply without a status', { ...reply, status: undefined }],
    ['a reply with a status as text', { ...reply, status: '200' }],
    ['a reply without a body', { ...reply, body: undefined }],
    ['a reply with a body as text', { ...reply, body: 'text' }],
    ['a reply with a body as a plain array', { ...reply, body: [1, 2] }],
    ['a reply without headers', { ...reply, headers: undefined }],
    ['a reply with null headers', { ...reply, headers: null }],
    ['a reply with headers as text', { ...reply, headers: 'x' }],
    ['warmed without an id', { type: 'warmed', status: 204 }],
    ['warmed with an id as text', { type: 'warmed', id: '1', status: 204 }],
    ['warmed without a status', { type: 'warmed', id: 1 }],
    ['warmed with a status as text', { type: 'warmed', id: 1, status: '204' }],
  ])('refuses %s', (_name, message) => {
    expect(isFromWorker(message)).toBe(false);
  });
});

describe('WORKER_KEY_HEADER', () => {
  it('is a lower-case header name', () => {
    expect(WORKER_KEY_HEADER).toBe('x-avc-worker-key');
  });
});
