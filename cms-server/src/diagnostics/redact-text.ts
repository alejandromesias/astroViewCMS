// Redacts an error text for a problem report (3.8b review, PR 142). Both the known secrets and the sensitive parts of every URL
// in the text (its user info, its query and its fragment) are found in the ORIGINAL text, and the union of their spans is
// removed in one pass. So one redaction cannot change what the other sees: a secret that is a URL's scheme does not hide the
// URL's query, and a secret that is itself a URL with a query is removed whole. Scrubbing and path relativizing happen after
// this (scrub.ts), and the first line is cut last (report.ts).

/** Every URL in a text: from its scheme to the last character before the punctuation that follows it. An apostrophe inside a
 *  URL belongs to it (`'https://h/r?t=a'b': 403` is one URL). */
const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s"`<>]*[^\s"`<>:.,;')]/gi;

interface Span {
  readonly start: number;
  readonly end: number;
}

/** The spans of every occurrence of each secret, overlapping occurrences included. An empty secret is skipped. */
function secretSpansOf(text: string, secrets: readonly string[]): Span[] {
  const spans: Span[] = [];
  for (const secret of secrets) {
    if (secret === '') continue;
    for (
      let at = text.indexOf(secret);
      at !== -1;
      at = text.indexOf(secret, at + 1)
    ) {
      spans.push({ start: at, end: at + secret.length });
    }
  }
  return spans;
}

/** The spans of one URL's user info (up to and including its `@`), query and fragment. `base` is the URL's offset in the text. */
function componentSpansOf(url: string, base: number): Span[] {
  const spans: Span[] = [];
  const schemeEnd = url.indexOf('://') + 3;
  const authority = url.slice(schemeEnd).split(/[/?#]/, 1)[0] ?? '';
  const at = authority.lastIndexOf('@');
  if (at !== -1) {
    spans.push({ start: base + schemeEnd, end: base + schemeEnd + at + 1 });
  }
  const query = url.indexOf('?');
  const fragment = url.indexOf('#');
  if (query !== -1 && (fragment === -1 || query < fragment)) {
    spans.push({
      start: base + query,
      end: base + (fragment === -1 ? url.length : fragment),
    });
  }
  if (fragment !== -1)
    spans.push({ start: base + fragment, end: base + url.length });
  return spans;
}

/**
 * The text with its secrets and the sensitive parts of its URLs removed. A run of overlapping spans is one piece: if it
 * lies inside one URL component, it is removed; if it holds a secret that is not inside a component, it becomes `***`.
 */
export function redactText(text: string, secrets: readonly string[]): string {
  const componentSpans: Span[] = [];
  for (const match of text.matchAll(URL_IN_TEXT)) {
    componentSpans.push(...componentSpansOf(match[0], match.index ?? 0));
  }
  const secretSpans = secretSpansOf(text, secrets);
  const tagged = [
    ...secretSpans.map((span) => ({ ...span, secret: true })),
    ...componentSpans.map((span) => ({ ...span, secret: false })),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  const pieces: Array<{ start: number; end: number; hasSecret: boolean }> = [];
  for (const span of tagged) {
    const last = pieces.at(-1);
    if (last !== undefined && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      last.hasSecret ||= span.secret;
    } else {
      pieces.push({ start: span.start, end: span.end, hasSecret: span.secret });
    }
  }
  let out = '';
  let cursor = 0;
  for (const piece of pieces) {
    out += text.slice(cursor, piece.start);
    const insideComponent = componentSpans.some(
      (component) =>
        component.start <= piece.start && piece.end <= component.end,
    );
    if (piece.hasSecret && !insideComponent) out += '***';
    cursor = piece.end;
  }
  return out + text.slice(cursor);
}
