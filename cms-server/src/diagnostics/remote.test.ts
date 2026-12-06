import { describe, expect, it } from 'vitest';
import { credentialsOf, remoteForReport } from './remote.ts';

describe('remoteForReport', () => {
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
