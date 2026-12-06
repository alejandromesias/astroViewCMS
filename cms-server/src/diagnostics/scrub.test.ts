import { describe, expect, it } from 'vitest';
import { scrubberOf } from './scrub.ts';

// Windows folders: the site under the user's home folder.
const WIN_HOME = 'C:\\Users\\aleja';
const WIN_SITE = `${WIN_HOME}\\DesignWork\\site`;

describe('scrubberOf: secrets', () => {
  it('replaces every occurrence of each secret with ***', () => {
    const scrub = scrubberOf({
      secrets: ['s3cret-token'],
      siteFolder: '/site',
      homeFolder: '/home/alice',
    });
    expect(scrub('a s3cret-token and s3cret-token again')).toBe(
      'a *** and *** again',
    );
  });

  it('replaces the longer secret when one contains the other, whatever the order', () => {
    const inOrder = scrubberOf({
      secrets: ['abc', 'abcdef'],
      siteFolder: '/site',
      homeFolder: '/home/alice',
    });
    const reversed = scrubberOf({
      secrets: ['abcdef', 'abc'],
      siteFolder: '/site',
      homeFolder: '/home/alice',
    });
    expect(inOrder('x abcdef y')).toBe('x *** y');
    expect(reversed('x abcdef y')).toBe('x *** y');
  });

  it('skips an empty secret, which would otherwise match between every character', () => {
    const scrub = scrubberOf({
      secrets: [''],
      siteFolder: '/site',
      homeFolder: '/home/alice',
    });
    expect(scrub('plain text')).toBe('plain text');
  });

  it('leaves a text with no secret in it unchanged', () => {
    const scrub = scrubberOf({
      secrets: ['s3cret-token'],
      siteFolder: '/site',
      homeFolder: '/home/alice',
    });
    expect(scrub('nothing to hide')).toBe('nothing to hide');
  });
});

describe('scrubberOf: paths', () => {
  it('shows the site folder as . and keeps the rest of the path', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: WIN_SITE,
      homeFolder: WIN_HOME,
    });
    expect(scrub(`failed at ${WIN_SITE}\\cms.config.ts`)).toBe(
      'failed at .\\cms.config.ts',
    );
  });

  it('shows a Windows path written with forward slashes as relative too', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: WIN_SITE,
      homeFolder: WIN_HOME,
    });
    expect(scrub('git says C:/Users/aleja/DesignWork/site/.cms/repo')).toBe(
      'git says ./.cms/repo',
    );
  });

  it('shows the home folder as ~ when the text is outside the site', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: WIN_SITE,
      homeFolder: WIN_HOME,
    });
    expect(scrub(`read ${WIN_HOME}\\notes.txt`)).toBe('read ~\\notes.txt');
  });

  it('does not cut a folder out of a longer name: a sibling of the site, a home that is a prefix of another', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: WIN_SITE,
      homeFolder: WIN_HOME,
    });
    expect(scrub(`read ${WIN_SITE}2\\a.txt`)).toBe(
      `read ${WIN_SITE}2\\a.txt`.replace(WIN_HOME, '~'),
    );
    expect(scrub('read C:\\Users\\alejandro\\x')).toBe(
      'read C:\\Users\\alejandro\\x',
    );
    expect(scrub(`'${WIN_HOME}': not found`)).toBe("'~': not found");
    expect(scrub(WIN_HOME)).toBe('~');
  });

  it('shows the site folder before the home folder, so a site under home is only .', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: WIN_SITE,
      homeFolder: WIN_HOME,
    });
    expect(scrub(WIN_SITE)).toBe('.');
    expect(scrub(WIN_HOME)).toBe('~');
  });

  it('makes posix paths relative the same way', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: '/home/alice/site',
      homeFolder: '/home/alice',
    });
    expect(scrub('/home/alice/site/.cms/repo and /home/alice/other')).toBe(
      './.cms/repo and ~/other',
    );
  });

  it('skips the home folder when it is empty', () => {
    const scrub = scrubberOf({
      secrets: [],
      siteFolder: '/site',
      homeFolder: '',
    });
    expect(scrub('text with no path')).toBe('text with no path');
  });

  it('replaces the secrets before the folders, so a secret inside a path is hidden', () => {
    const scrub = scrubberOf({
      secrets: ['alice'],
      siteFolder: '/home/alice/site',
      homeFolder: '/home/alice',
    });
    expect(scrub('/home/alice/site/x')).toBe('/home/***/site/x');
  });
});
