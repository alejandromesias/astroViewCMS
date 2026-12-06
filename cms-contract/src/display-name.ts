// The name a document has in a list (PHASE-3-DESIGN 5.2 and 5.8): its `title`, else its `name`, else its first string
// field, else its id. cms-server computes it for GET /api/documents (3.3b) and the editor shows it, so both use this rule.
// The value is a document's data, so every key is read as an own property (Object.hasOwn), never through the prototype.

/** The name of a document for a list. An empty or blank string is not a name, so the next rule is tried. */
export function documentDisplayName(value: unknown, id: string): string {
  if (!isRecord(value)) return id;
  for (const key of ['title', 'name'] as const) {
    const named: unknown = Object.hasOwn(value, key) ? value[key] : undefined;
    if (isName(named)) return named;
  }
  return Object.values(value).find(isName) ?? id;
}

/** A string with some text in it. */
function isName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** A JSON object: a plain object that is not an array. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
