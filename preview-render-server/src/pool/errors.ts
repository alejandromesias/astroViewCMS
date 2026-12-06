// The errors of the render pool and the answers they become (WORKPLAN 3.0d). The body keeps the shape of the CMS
// API's errors (`error` names the code, `message` says it) and adds `code`, so the editor reads either.

/** `superseded`: a newer render of the page took the waiting slot. `render-timeout`: the render ran too long and its
 *  worker was stopped. `render-worker-failed`: the worker could not load the site's code or died. */
export type PoolErrorCode =
  | 'superseded'
  | 'render-timeout'
  | 'render-worker-failed';

const STATUS: Record<PoolErrorCode, number> = {
  superseded: 409,
  'render-timeout': 504,
  'render-worker-failed': 503,
};

export class PoolError extends Error {
  readonly code: PoolErrorCode;
  /** Seconds until a retry can work: set for a worker that is backing off. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: PoolErrorCode,
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'PoolError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The first line of an error's message, or of the text itself. */
export function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0]?.trim() ?? '';
}

/** The JSON answer of a pool error. A backing-off worker adds `Retry-After`. */
export function errorResponse(error: PoolError): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
  if (error.retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(error.retryAfterSeconds);
  }
  return new Response(
    JSON.stringify({
      error: error.code,
      code: error.code,
      message: error.message,
    }),
    { status: STATUS[error.code], headers },
  );
}
