import { describe, expect, it } from 'vitest';
import {
  credentialsOf,
  hideLocalPath,
  queryAndFragmentTextOf,
  queryValuesOf,
  remoteForReport,
} from './remote.ts';

describe('remoteForReport', () => {
  it('removes a query that runs across a line break', () => {
    expect(remoteForReport('https://host/repo?t=ab\nmore')).toBe(
      'https://host/repo',
    );
  });

  it('removes the user, the password and the query string of a URL', () => {
    expect(remoteForReport('https://user:token@host/repo.git?x=1')).toBe(
      'https://host/repo.git',
    );
  });

  it('removes the fragment, and keeps the port and the path', () => {
    expect(remoteForReport('ssh://git:pw@host:2222/org/repo.git#main')).toBe(
      'ssh://host:2222/org/repo.git',
    );
  });

  it('keeps a URL with no credentials as it is', () => {
    expect(remoteForReport('https://host/org/repo.git')).toBe(
      'https://host/org/repo.git',
    );
  });

  it('removes only the query, when there is no user info', () => {
    expect(remoteForReport('https://host/repo.git?token=abc')).toBe(
      'https://host/repo.git',
    );
  });

  it('removes a user name that has no password, such as a token', () => {
    expect(remoteForReport('https://ghp_token@host/repo.git')).toBe(
      'https://host/repo.git',
    );
  });

  it('keeps the at sign of a path after the host', () => {
    expect(remoteForReport('https://host/a@b/repo.git')).toBe(
      'https://host/a@b/repo.git',
    );
  });

  it('keeps an scp-like remote as it is, since it has no scheme', () => {
    expect(remoteForReport('git@host:org/repo.git')).toBe(
      'git@host:org/repo.git',
    );
  });

  it('keeps a local path as it is', () => {
    expect(remoteForReport('/srv/remotes/repo.git')).toBe(
      '/srv/remotes/repo.git',
    );
  });

  it('keeps a remote with one slash after its colon, which is not a URL', () => {
    expect(remoteForReport('https:/host/repo.git?x=1')).toBe(
      'https:/host/repo.git?x=1',
    );
  });
});

describe('credentialsOf', () => {
  it('gives the user name and the password of a URL', () => {
    expect(credentialsOf('https://user:token@host/repo.git?x=1')).toEqual([
      'user',
      'token',
    ]);
  });

  it('gives a user name alone, such as a token used as the user', () => {
    expect(credentialsOf('https://ghp_token@host/repo.git')).toEqual([
      'ghp_token',
    ]);
  });

  it('gives a password alone, with an empty user name', () => {
    expect(credentialsOf('https://:secret@host/repo.git')).toEqual(['secret']);
  });

  it('splits at the first colon, so a password may hold colons', () => {
    expect(credentialsOf('https://user:a:b@host/repo.git')).toEqual([
      'user',
      'a:b',
    ]);
  });

  it('takes the user info up to the last at sign before the path', () => {
    expect(credentialsOf('https://user:p@ss@host/repo.git')).toEqual([
      'user',
      'p@ss',
    ]);
  });

  it('gives nothing for a URL with no user info', () => {
    expect(credentialsOf('https://host/repo.git')).toEqual([]);
  });

  it('gives nothing for an empty user info', () => {
    expect(credentialsOf('https://@host/repo.git')).toEqual([]);
  });

  it('gives nothing for an scp-like or a local remote', () => {
    expect(credentialsOf('git@host:org/repo.git')).toEqual([]);
    expect(credentialsOf('/srv/remotes/repo.git')).toEqual([]);
  });
});

describe('queryValuesOf', () => {
  it('gives the values of the query string that are long enough to be a secret', () => {
    expect(
      queryValuesOf('https://host/repo.git?token=abcd1234&x=1&sig=wxyz'),
    ).toEqual(['abcd1234', 'wxyz']);
  });

  it('gives a value of four characters and not one of three', () => {
    expect(queryValuesOf('https://host/r.git?a=abcd&b=abc')).toEqual(['abcd']);
  });

  it('stops at the fragment', () => {
    expect(queryValuesOf('https://host/r.git?a=abcdef#frag-ment')).toEqual([
      'abcdef',
    ]);
  });

  it('does not read a question mark after the first hash as a query', () => {
    expect(
      queryValuesOf('https://example.org/demo.git#section?detail=abcdef'),
    ).toEqual([]);
  });

  it('gives nothing without a query, and nothing for a remote with no scheme', () => {
    expect(queryValuesOf('https://host/r.git')).toEqual([]);
    expect(queryValuesOf('git@host:org/r.git?x=abcdef')).toEqual([]);
  });
});

describe('queryAndFragmentTextOf', () => {
  it('gives the query with its question mark, and the fragment with its hash', () => {
    expect(queryAndFragmentTextOf('https://host/repo?t=.,;#frag')).toEqual([
      '?t=.,;',
      '#frag',
    ]);
  });

  it('reads a question mark after the first hash as part of the fragment', () => {
    expect(
      queryAndFragmentTextOf('https://example.org/demo.git#section?detail'),
    ).toEqual(['#section?detail']);
  });

  it('gives nothing for a remote with no query or fragment, empty ones, or no scheme', () => {
    expect(queryAndFragmentTextOf('https://host/repo.git')).toEqual([]);
    expect(queryAndFragmentTextOf('https://host/repo.git?#')).toEqual([]);
    expect(queryAndFragmentTextOf('git@host:org/r.git?x=1#y')).toEqual([]);
  });
});

describe('hideLocalPath', () => {
  it.each([
    ['/srv/remotes/site.git', '<local path>/site.git'],
    ['C:\\remotes\\site.git', '<local path>/site.git'],
    ['c:/remotes/site.git', '<local path>/site.git'],
    ['\\\\server\\share\\site.git', '<local path>/site.git'],
  ])('shows only the last name of the absolute path %s', (path, shown) => {
    expect(hideLocalPath(path)).toBe(shown);
  });

  it.each([
    'https://host/repo.git',
    'git@host:org/repo.git',
    '.\\remote.git',
    './remote.git',
    '~/remote.git',
  ])('keeps %s as it is', (remote) => {
    expect(hideLocalPath(remote)).toBe(remote);
  });
});
