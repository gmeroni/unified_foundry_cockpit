// Records that a scenario was applied, after the browser's live save of the
// merged plan succeeded: who, when, at which live revision. Writes the audit
// line. Quotations Edit; the live save itself checked the pages it touched.

import type { NextRequest } from 'next/server';
import { serveScenario } from '../../serve.ts';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return serveScenario(request, { kind: 'applied', id: (await context.params).id });
}
