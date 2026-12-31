// A scenario's edited plan: PUT replaces it (Quotations Edit, If-Match rev).
// Never the live plan: that is PUT /api/state, which scenario mode cannot reach.

import type { NextRequest } from 'next/server';
import { serveScenario } from '../../serve.ts';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return serveScenario(request, { kind: 'plan', id: (await context.params).id });
}
