import { homedir, release } from 'node:os';
import { join, sep } from 'node:path';
import type { StatusBody, VersionsBody } from 'cms-contract';
import { describe, expect, it } from 'vitest';
import type { BundleRef, BundleSource } from '../bundle/source.ts';
import { redact } from '../git/exec.ts';
import type { StatusSource } from '../preview/status.ts';
import { type DiagnosticsInput, diagnosticsOf, type OsInfo } from './report.ts';

const VERSIONS: VersionsBody = {
  avc: '0.1.0-alpha.0',
  protocol: 2,
  astro: '5.7.1',
  node: '26.0.0',
};
const OS: OsInfo = { platform: 'linux', release: '6.8.0', arch: 'x64' };
const SITE_FOLDER = join(homedir(), 'DesignWork', 'site');
const SITE_COMMIT = 'a'.repeat(40);

/** A status with every field at its start value, as the status holder reads it on a healthy start. */
function statusOf(overrides: Partial<StatusBody> = {}): StatusBody {
  return {
    builder: 'on',
    build: { state: 'idle', error: null, failedCommit: null },
    node: { state: 'ready', bundleId: 'b-1', error: null },
    lastSync: null,
    syncError: null,
    renamed: [],
    changesetSize: null,
    publish: { state: 'idle', error: null },
    renderMode: 'shared',
    renderSpares: null,
    errors: { protocolMismatch: null, upstreamBuildFailed: null, swap: null },
    ...overrides,
  };
}

const statusSource = (status: StatusBody): StatusSource => ({
  snapshot: async () => status,
});

/** A bundle source that names one bundle, with the identity of a bundle.json. */
function bundleWith(
  identity: Partial<BundleRef['identity']> = {},
): BundleSource {
  return {
    current: async () => ({
      dir: join(SITE_FOLDER, '.cms', 'bundles', 'b-1'),
      identity: {
        bundleId: 'b-1',
        siteCommit: SITE_COMMIT,
        protocolVersion: 2,
        schemaVersion: 1,
        astroVersion: '5.7.1',
        builtAt: '2026-12-06T10:00:00.000Z',
        ...identity,
      },
    }),
  };
}

/** The input of a report: a healthy site, with the given status and bundle. */
function inputOf(overrides: Partial<DiagnosticsInput> = {}): DiagnosticsInput {
  return {
    site: 'demo',
    versions: VERSIONS,
    renderIsolation: { mode: 'fresh', spares: 1, idleMinutes: 10 },
    remote: 'https://host/repo.git',
    siteFolder: SITE_FOLDER,
    secrets: ['preview-token-value', 'preview-internal-value'],
    bundle: bundleWith(),
    status: statusSource(statusOf()),
    ...overrides,
  };
}

describe('diagnosticsOf', () => {
  it('answers the identity of a healthy site, with no errors', async () => {
    expect(await diagnosticsOf(inputOf(), OS)).toStrictEqual({
      site: 'demo',
      versions: VERSIONS,
      os: OS,
      remote: 'https://host/repo.git',
      bundle: {
        bundleId: 'b-1',
        siteCommit: SITE_COMMIT,
        protocolVersion: 2,
        schemaVersion: 1,
        astroVersion: '5.7.1',
        builtAt: '2026-12-06T10:00:00.000Z',
      },
      build: { builder: 'on', state: 'idle', failedCommit: null },
      sync: { lastSync: null },
      publish: { state: 'idle' },
      renderIsolation: { mode: 'fresh', spares: 1, idleMinutes: 10 },
      renderMode: 'shared',
      renderSpares: null,
      errors: {
        build: null,
        sync: null,
        publish: null,
        swap: null,
        protocolMismatch: null,
        upstreamBuildFailed: null,
      },
    });
  });

  it('shows the configured isolation and the mode the preview last rendered in, as the status has them', async () => {
    const body = await diagnosticsOf(
      inputOf({
        renderIsolation: { mode: 'auto', spares: 0, idleMinutes: 15 },
        status: statusSource(
          statusOf({ renderMode: 'auto (checking)', renderSpares: 1 }),
        ),
      }),
      OS,
    );
    expect(body.renderIsolation).toStrictEqual({
      mode: 'auto',
      spares: 0,
      idleMinutes: 15,
    });
    expect(body.renderMode).toBe('auto (checking)');
    expect(body.renderSpares).toBe(1);
  });

  it('answers every status error that is set, in its own field', async () => {
    const status = statusOf({
      builder: 'off',
      build: { state: 'failed', error: 'boom', failedCommit: 'c'.repeat(40) },
      lastSync: '2026-12-06T10:01:00.000Z',
      syncError: 'fetch refused',
      publish: { state: 'failed', error: 'push refused' },
      errors: {
        protocolMismatch: 'protocol 1 is not 2',
        upstreamBuildFailed: { sha: 'd'.repeat(40), firstError: 'bad import' },
        swap: 'the swap failed',
      },
    });
    const body = await diagnosticsOf(
      inputOf({ status: statusSource(status) }),
      OS,
    );
    expect(body.build).toStrictEqual({
      builder: 'off',
      state: 'failed',
      failedCommit: 'c'.repeat(40),
    });
    expect(body.sync).toStrictEqual({ lastSync: '2026-12-06T10:01:00.000Z' });
    expect(body.publish).toStrictEqual({ state: 'failed' });
    expect(body.errors).toStrictEqual({
      build: 'boom',
      sync: 'fetch refused',
      publish: 'push refused',
      swap: 'the swap failed',
      protocolMismatch: 'protocol 1 is not 2',
      upstreamBuildFailed: { sha: 'd'.repeat(40), firstError: 'bad import' },
    });
  });

  it('shows only the first line of the build error, so no text after it shows', async () => {
    const status = statusOf({
      build: {
        state: 'failed',
        error: 'MDX failed to compile\n  near: DOCUMENT TEXT FROM A POST',
        failedCommit: null,
      },
    });
    const body = await diagnosticsOf(
      inputOf({ status: statusSource(status) }),
      OS,
    );
    expect(body.errors.build).toBe('MDX failed to compile');
    expect(JSON.stringify(body)).not.toContain('DOCUMENT TEXT');
  });

  it('shows the first line of a build error that ends its line with a carriage return', async () => {
    const status = statusOf({
      build: {
        state: 'failed',
        error: 'first line\r\nsecond',
        failedCommit: null,
      },
    });
    const body = await diagnosticsOf(
      inputOf({ status: statusSource(status) }),
      OS,
    );
    expect(body.errors.build).toBe('first line');
  });

  it('shows the first line of the error of the upstream build', async () => {
    const status = statusOf({
      errors: {
        protocolMismatch: null,
        upstreamBuildFailed: {
          sha: 'e'.repeat(40),
          firstError: 'first\nsecond',
        },
        swap: null,
      },
    });
    const body = await diagnosticsOf(
      inputOf({ status: statusSource(status) }),
      OS,
    );
    expect(body.errors.upstreamBuildFailed).toStrictEqual({
      sha: 'e'.repeat(40),
      firstError: 'first',
    });
  });

  it('never shows the preview secrets, nor the token of the remote, in any error', async () => {
    const status = statusOf({
      syncError:
        'fetch of https://user:remote-token@host failed with preview-token-value',
      publish: { state: 'failed', error: 'preview-internal-value refused' },
      errors: {
        protocolMismatch: null,
        upstreamBuildFailed: null,
        swap: 'swap saw preview-token-value',
      },
    });
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://user:remote-token@host/repo.git?x=1',
        status: statusSource(status),
      }),
      OS,
    );
    const text = JSON.stringify(body);
    expect(text).not.toContain('preview-token-value');
    expect(text).not.toContain('preview-internal-value');
    expect(text).not.toContain('remote-token');
    // The URL in the text shows no user info at all: the report removes it from every URL (remoteForReport).
    expect(body.errors.sync).toBe('fetch of https://host failed with ***');
    expect(body.errors.publish).toBe('*** refused');
    expect(body.errors.swap).toBe('swap saw ***');
  });

  it('removes the credentials and the query string of the remote', async () => {
    const body = await diagnosticsOf(
      inputOf({ remote: 'https://user:token@host/repo.git?x=1' }),
      OS,
    );
    expect(body.remote).toBe('https://host/repo.git');
    expect(JSON.stringify(body)).not.toContain('token');
  });

  it('shows a local remote inside the site relative to the site', async () => {
    const body = await diagnosticsOf(
      inputOf({ remote: join(SITE_FOLDER, 'remote.git') }),
      OS,
    );
    expect(body.remote).toBe(`.${sep}remote.git`);
  });

  it('shows a path under the home folder relative to the site, or as ~ outside it', async () => {
    const body = await diagnosticsOf(
      inputOf({
        status: statusSource(
          statusOf({
            syncError: `read ${join(SITE_FOLDER, 'cms.config.ts')}`,
            publish: {
              state: 'failed',
              error: `read ${join(homedir(), 'notes.txt')}`,
            },
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(`read .${sep}cms.config.ts`);
    expect(body.errors.publish).toBe(`read ${join('~', 'notes.txt')}`);
  });

  it('hides the values of the remote query string wherever an error prints the URL', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo.git?token=sup3rsecret',
        status: statusSource(
          statusOf({
            syncError: 'fetch https://host/repo.git?token=sup3rsecret failed',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe('fetch https://host/repo.git failed');
    expect(JSON.stringify(body)).not.toContain('sup3rsecret');
  });

  it('hides a short query value where an error echoes the remote URL, whatever its length', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo.git?t=ab',
        status: statusSource(
          statusOf({
            syncError:
              'fatal: unable to access https://host/repo.git?t=ab: 403',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo.git: 403',
    );
    expect(JSON.stringify(body)).not.toContain('t=ab');
  });

  it('hides the user name and password where an error echoes the remote URL', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://alice:s3cret-pw@host/repo.git',
        status: statusSource(
          statusOf({
            syncError:
              'fatal: unable to access https://alice:s3cret-pw@host/repo.git',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo.git',
    );
    expect(JSON.stringify(body)).not.toContain('alice');
  });

  it('scrubs a secret before it cuts the line, so a secret that spans the cut shows no part of itself', async () => {
    const secret = 'zq-first-half\nzq-second-half';
    const status = statusOf({
      build: {
        state: 'failed',
        error: `build failed with ${secret} and more\n  DOCUMENT TEXT`,
        failedCommit: null,
      },
    });
    const body = await diagnosticsOf(
      inputOf({ secrets: [secret], status: statusSource(status) }),
      OS,
    );
    expect(body.errors.build).toBe('build failed with *** and more');
    expect(JSON.stringify(body)).not.toContain('zq-');
  });

  it('hides the query of a remote echoed through the Git redactor, whatever its length', async () => {
    // Git's own redaction runs before a message reaches the report: user info becomes `***@`.
    const gitEcho = redact(
      'fatal: unable to access https://alice:s3cret-pw@host/repo.git?t=ab: 403',
    );
    expect(gitEcho).toBe(
      'fatal: unable to access https://***@host/repo.git?t=ab: 403',
    );
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://alice:s3cret-pw@host/repo.git?t=ab',
        status: statusSource(statusOf({ syncError: gitEcho })),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo.git: 403',
    );
    expect(JSON.stringify(body)).not.toContain('t=ab');
    expect(JSON.stringify(body)).not.toContain('alice');
  });

  it('removes a URL query even when the configured user name is the scheme word (overlapping secrets)', async () => {
    // The user name "https" occurs as the scheme of the echoed URL. Both the secret and the query must go.
    const gitEcho = redact(
      "fatal: unable to access 'https://https:secretpw@host/repo.git?t=abc': 403",
    );
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://https:secretpw@host/repo.git?t=abc',
        status: statusSource(statusOf({ syncError: gitEcho })),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      "fatal: unable to access '***://host/repo.git': 403",
    );
    expect(JSON.stringify(body)).not.toContain('t=abc');
    expect(JSON.stringify(body)).not.toContain('secretpw');
  });

  it('removes a short query value with an apostrophe, where Git echoes the configured remote', async () => {
    const gitEcho = redact(
      "fatal: unable to access 'https://alice:s3cret-pw@host/repo?t=a'b': 403",
    );
    const body = await diagnosticsOf(
      inputOf({
        remote: "https://alice:s3cret-pw@host/repo?t=a'b",
        status: statusSource(statusOf({ syncError: gitEcho })),
      }),
      OS,
    );
    expect(JSON.stringify(body)).not.toContain("a'b");
    expect(JSON.stringify(body)).not.toContain('alice');
    expect(body.errors.sync).toBe(
      "fatal: unable to access 'https://host/repo': 403",
    );
  });

  it('removes a query with a short punctuation-ending value where Git echoes the remote', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo?t=.,;',
        status: statusSource(
          statusOf({
            syncError: "fatal: unable to access 'https://host/repo?t=.,;': 403",
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      "fatal: unable to access 'https://host/repo': 403",
    );
    expect(body.remote).toBe('https://host/repo');
  });

  it('removes the query of a configured remote that Git echoes unquoted, with a punctuation value', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://alice:s3cret-pw@host/repo?t=.,;',
        status: statusSource(
          statusOf({
            syncError: redact(
              'fatal: unable to access https://alice:s3cret-pw@host/repo?t=.,; 403',
            ),
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo 403',
    );
    expect(JSON.stringify(body)).not.toContain('.,;');
    expect(JSON.stringify(body)).not.toContain('alice');
  });

  it('removes the query of a configured remote that an error echoes unquoted and verbatim', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo?t=.,;',
        status: statusSource(
          statusOf({
            syncError: 'fatal: unable to access https://host/repo?t=.,; 403',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo 403',
    );
  });

  it('keeps the prose punctuation that follows an echoed query of the configured remote', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo?t=.,;',
        status: statusSource(
          statusOf({
            syncError: 'fatal: https://host/repo?t=.,;. Retrying 403',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe('fatal: https://host/repo. Retrying 403');
  });

  it('removes the fragment of a configured remote that Git echoes unquoted, with a punctuation value', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://alice:s3cret-pw@host/repo#.,;',
        status: statusSource(
          statusOf({
            syncError: redact(
              'fatal: unable to access https://alice:s3cret-pw@host/repo#.,; 403',
            ),
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://host/repo 403',
    );
    expect(body.remote).toBe('https://host/repo');
    expect(JSON.stringify(body)).not.toContain('.,;');
    expect(JSON.stringify(body)).not.toContain('alice');
  });

  it('reads a question mark after the fragment hash as part of the fragment, not as a query', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://example.org/demo.git#section?detail',
        status: statusSource(
          statusOf({
            syncError:
              'fatal: unable to access https://example.org/demo.git#section?detail 403',
          }),
        ),
      }),
      OS,
    );
    expect(body.remote).toBe('https://example.org/demo.git');
    expect(body.errors.sync).toBe(
      'fatal: unable to access https://example.org/demo.git 403',
    );
  });

  it('masks a known secret that runs from the remote path into its query, in the remote field', async () => {
    const body = await diagnosticsOf(
      inputOf({
        remote: 'https://host/repo.git?x=1',
        secrets: ['repo.git?x=1'],
      }),
      OS,
    );
    expect(body.remote).toBe('https://host/***');
  });

  it('cuts an error at a carriage return and at the Unicode line and paragraph separators', async () => {
    const status = statusOf({
      build: { state: 'failed', error: 'first\rsecond', failedCommit: null },
      syncError: 'alpha beta',
      publish: { state: 'failed', error: 'gamma delta' },
    });
    const body = await diagnosticsOf(
      inputOf({ status: statusSource(status) }),
      OS,
    );
    expect(body.errors.build).toBe('first');
    expect(body.errors.sync).toBe('alpha');
    expect(body.errors.publish).toBe('gamma');
  });

  it('removes a known secret that is itself a URL with a query, as one value', async () => {
    const body = await diagnosticsOf(
      inputOf({
        secrets: ['https://h.example/x?k=sekret-value'],
        status: statusSource(
          statusOf({
            syncError: 'fetch https://h.example/x?k=sekret-value failed',
          }),
        ),
      }),
      OS,
    );
    expect(body.errors.sync).toBe('fetch *** failed');
    expect(JSON.stringify(body)).not.toContain('h.example');
    expect(JSON.stringify(body)).not.toContain('sekret');
  });

  it('shows a local remote outside the site and the home folder by its last name only', async () => {
    const body = await diagnosticsOf(
      inputOf({ remote: '/srv/remotes/site.git' }),
      OS,
    );
    expect(body.remote).toBe('<local path>/site.git');
  });

  it('answers no bundle when the source has none', async () => {
    const body = await diagnosticsOf(
      inputOf({ bundle: { current: async () => null } }),
      OS,
    );
    expect(body.bundle).toBeNull();
  });

  it('answers no bundle, and no error, when bundle.json cannot be read', async () => {
    const body = await diagnosticsOf(
      inputOf({
        bundle: {
          current: async () => {
            throw new Error('bundle.json is not valid JSON');
          },
        },
      }),
      OS,
    );
    expect(body.bundle).toBeNull();
  });

  it('answers a bundle with no schema version as null', async () => {
    const body = await diagnosticsOf(
      inputOf({ bundle: bundleWith({ schemaVersion: undefined }) }),
      OS,
    );
    expect(body.bundle?.schemaVersion).toBeNull();
  });

  it('answers a bundle with no git commit as null', async () => {
    const body = await diagnosticsOf(
      inputOf({ bundle: bundleWith({ siteCommit: null }) }),
      OS,
    );
    expect(body.bundle?.siteCommit).toBeNull();
  });

  it('answers the operating system of this machine when none is given', async () => {
    const body = await diagnosticsOf(inputOf());
    expect(body.os).toStrictEqual({
      platform: process.platform,
      release: release(),
      arch: process.arch,
    });
  });
});
