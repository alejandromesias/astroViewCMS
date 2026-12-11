// Redacts an error text for a problem report (3.8b review, PR 142). Both the known secrets and the sensitive parts of every URL
// in the text (its user info, its query and its fragment) are found in the ORIGINAL text, and the union of their spans is
// removed in one pass. So one redaction cannot change what the other sees: a secret that is a URL's scheme does not hide the
// URL's query, and a secret that is itself a URL with a query is removed whole. Scrubbing and path relativizing happen after
// this (scrub.ts), and the first line is cut last (report.ts).

/** Every URL token in a text: from its scheme to the end of the token. A token ends at a space, a double quote, a backtick, an
 *  angle bracket or an apostrophe that is not followed by a letter or digit, so `'https://h/r?t=a'b': 403` is one token. */
const URL_TOKEN = /[a-z][a-z0-9+.-]*:\/\/(?:[^\s"`<>']|'(?=[a-z0-9]))*/gi;

/** Punctuation that ends a sentence or a list item after a URL, and is not part of it. */
const TRAILING_PUNCTUATION = /[.,;:!)]+$/;

interface Span {
  readonly start: number;
  readonly end: number;
}

/** The spans of every occurrence of each value, overlapping occurrences included. An empty value is skipped. */
function occurrencesOf(text: string, values: readonly string[]): Span[] {
  const spans: Span[] = [];
  for (const value of values) {
    if (value === '') continue;
    for (
      let at = text.indexOf(value);
      at !== -1;
      at = text.indexOf(value, at + 1)
    ) {
      spans.push({ start: at, end: at + value.length });
    }
  }
  return spans;
}

/** The URL of a token. A token that a space follows loses its trailing sentence punctuation. A token closed by a quote or a
 *  bracket, or ending the text (a remote is a whole URL), keeps all of it, so a query value that ends in punctuation is
 *  removed whole. */
function urlOf(text: string, at: number, token: string): string {
  const end = at + token.length;
  return /\s/.test(text.charAt(end))
    ? token.replace(TRAILING_PUNCTUATION, '')
    : token;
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
 * The text with its secrets and the sensitive parts of its URLs removed. `remoteTails` are the query and the fragment of the
 * configured remote, each with its `?` or `#`: each occurrence is removed as a URL component, whether Git masked the user
 * info or not, and even where no URL token holds it. A run of overlapping spans is one piece: if it lies inside one
 * component, it is removed; if it holds a secret that is not inside a component, it becomes `***`.
 */
export function redactText(
  text: string,
  secrets: readonly string[],
  remoteTails: readonly string[] = [],
): string {
  const componentSpans = occurrencesOf(text, remoteTails);
  for (const match of text.matchAll(URL_TOKEN)) {
    const at = match.index ?? 0;
    componentSpans.push(...componentSpansOf(urlOf(text, at, match[0]), at));
  }
  const secretSpans = occurrencesOf(text, secrets);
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
