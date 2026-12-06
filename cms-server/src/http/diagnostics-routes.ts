// GET /api/diagnostics (3.3b, PHASE-3-DESIGN 5.8): the report a tester downloads (diagnostics/report.ts). It answers 200 in
// every state of the site: a missing bundle, or an error in the status, is part of the report, not a failure of the route.
import type { DiagnosticsBody } from 'cms-contract';
import type { Hono } from 'hono';
import { type DiagnosticsInput, diagnosticsOf } from '../diagnostics/report.ts';

/** Registers GET /api/diagnostics on `app`. The input is the report's (diagnostics/report.ts). */
export function registerDiagnosticsRoutes(
  app: Hono,
  input: DiagnosticsInput,
): void {
  app.get('/api/diagnostics', async (c) =>
    c.json((await diagnosticsOf(input)) satisfies DiagnosticsBody),
  );
}
