// The remote as a problem report shows it (3.3b, PHASE-3-DESIGN 5.8): a URL with its user name, password and query string
// removed. A remote with no `scheme://` (an scp-like `git@host:repo`, a local path) has no credentials in the URL sense and
// is returned as it is; scrub.ts makes any path in it relative.
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
// The user info of the authority: everything up to the last `@` before the path, the query or the fragment.
const USER_INFO = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)@/i;

/** The remote with its user info, query and fragment removed. */
export function remoteForReport(remote: string): string {
  if (!SCHEME.test(remote)) return remote;
  return remote.replace(USER_INFO, '$1').replace(/[?#].*$/, '');
}

/** The user name and the password of a remote URL: text that a report must not show. Empty for a remote without them. */
export function credentialsOf(remote: string): string[] {
  const userInfo = USER_INFO.exec(remote)?.[2];
  if (userInfo === undefined) return [];
  const colon = userInfo.indexOf(':');
  const parts =
    colon === -1
      ? [userInfo]
      : [userInfo.slice(0, colon), userInfo.slice(colon + 1)];
  return parts.filter((part) => part !== '');
}
