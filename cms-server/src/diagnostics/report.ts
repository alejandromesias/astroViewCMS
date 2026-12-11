// The body of GET /api/diagnostics (3.3b, PHASE-3-DESIGN 5.8): what a problem report needs, and no content and no secrets.
// It reads the status (the existing fields only: no ring buffer), the bundle's identity from bundle.json, and the versions
// read at start. Every string that can carry a path or a secret goes through the scrubber (scrub.ts), and the remote through
// remote.ts. A document is never read here.
import {
  homedir,
  arch as osArch,
  platform as osPlatform,
  release as osRelease,
} from 'node:os';
import type {
  DiagnosticsBody,
  RenderIsolationBody,
  VersionsBody,
} from 'cms-contract';
import type { BundleRef, BundleSource } from '../bundle/source.ts';
import type { StatusSource } from '../preview/status.ts';
import {
  credentialsOf,
  hideLocalPath,
  queryValuesOf,
  remoteForReport,
} from './remote.ts';
import { scrubberOf } from './scrub.ts';

/** The operating system the report names. */
export interface OsInfo {
  readonly platform: string;
  readonly release: string;
  readonly arch: string;
}

export interface DiagnosticsInput {
  readonly site: string;
  readonly versions: VersionsBody;
  /** The render isolation settings of the site config. */
  readonly renderIsolation: RenderIsolationBody;
  /** `git.remote` as the config has it: its credentials and query are removed before it is shown. */
  readonly remote: string;
  /** The folder of cms.config.ts, which the report shows as `.`. */
  readonly siteFolder: string;
  /** Values that must not show: the preview secrets. The remote's own credentials are added to them. */
  readonly secrets: readonly string[];
  readonly bundle: BundleSource;
  readonly status: StatusSource;
}

/** The report of this start. `os` defaults to the machine's; a test passes its own. */
export async function diagnosticsOf(
  input: DiagnosticsInput,
  os: OsInfo = osInfoOf(),
): Promise<DiagnosticsBody> {
  const scrub = scrubberOf({
    secrets: [
      ...input.secrets,
      ...credentialsOf(input.remote),
      ...queryValuesOf(input.remote),
    ],
    siteFolder: input.siteFolder,
    homeFolder: homedir(),
  });
  const shownRemote = remoteForReport(input.remote);
  /**
   * Every URL in a text, without the punctuation that follows it (`...?t=ab: 403` ends at `ab`). Git's own redaction has
   * already turned `user:secret@` into `***@` before the text gets here.
   */
  const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]*[^\s'"`<>:.,;)]/gi;
  /**
   * An error as the report shows it. The remote's own URL, wherever the text echoes it, becomes the remote as the report
   * shows it. Every other URL in the text gets the same treatment (user info, query and fragment removed), so a URL as
   * Git redacted it is shown without its query at any length. Then the text is scrubbed, and only then cut to its first
   * line: a secret that spans the line cut would otherwise leave its first part.
   */
  const lineOf = (text: string): string =>
    firstLineOf(
      scrub(
        (input.remote === ''
          ? text
          : text.replaceAll(input.remote, shownRemote)
        ).replace(URL_IN_TEXT, (url) => remoteForReport(url)),
      ),
    );
  const [status, bundle] = await Promise.all([
    input.status.snapshot(),
    bundleOf(input.bundle),
  ]);
  const upstream = status.errors.upstreamBuildFailed;
  return {
    site: input.site,
    versions: input.versions,
    os,
    remote: hideLocalPath(scrub(shownRemote)),
    bundle,
    build: {
      builder: status.builder,
      state: status.build.state,
      failedCommit: status.build.failedCommit,
    },
    sync: { lastSync: status.lastSync },
    publish: { state: status.publish.state },
    renderIsolation: input.renderIsolation,
    renderMode: status.renderMode,
    renderSpares: status.renderSpares,
    errors: {
      build: nullableOf(status.build.error, lineOf),
      sync: nullableOf(status.syncError, lineOf),
      publish: nullableOf(status.publish.error, lineOf),
      swap: nullableOf(status.errors.swap, lineOf),
      protocolMismatch: nullableOf(status.errors.protocolMismatch, lineOf),
      upstreamBuildFailed:
        upstream === null
          ? null
          : {
              sha: upstream.sha,
              firstError: lineOf(upstream.firstError),
            },
    },
  };
}

/** The identity of the current bundle from its bundle.json, or null when there is none or its bundle.json is invalid. */
async function bundleOf(
  source: BundleSource,
): Promise<DiagnosticsBody['bundle']> {
  let current: BundleRef | null;
  try {
    current = await source.current();
  } catch {
    // The bundle routes name what is wrong; the report only has no identity to show.
    return null;
  }
  if (current === null) return null;
  const { identity } = current;
  return {
    bundleId: identity.bundleId,
    siteCommit: identity.siteCommit,
    protocolVersion: identity.protocolVersion,
    schemaVersion: identity.schemaVersion ?? null,
    astroVersion: identity.astroVersion,
    builtAt: identity.builtAt,
  };
}

/** The first line of a text: a build's error can carry the content of a document after it. A CRLF line ends without its CR. */
function firstLineOf(text: string): string {
  const end = text.indexOf('\n');
  const line = end === -1 ? text : text.slice(0, end);
  return line.replace(/\r$/, '');
}

function nullableOf(
  text: string | null,
  change: (text: string) => string,
): string | null {
  return text === null ? null : change(text);
}

function osInfoOf(): OsInfo {
  return { platform: osPlatform(), release: osRelease(), arch: osArch() };
}
