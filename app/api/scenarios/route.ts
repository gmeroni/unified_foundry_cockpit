// What-if scenarios (migration 0022): GET lists them (Quotations View),
// POST copies the live plan into a new one (Quotations Edit).
// docs/design/2026-12-scenarios.md; the rules are server/scenarios.ts's.

import type { NextRequest } from 'next/server';
import { serveScenario } from './serve.ts';

export const dynamic = 'force-dynamic';

export function GET(request: NextRequest): Promise<Response> {
  return serveScenario(request, { kind: 'collection' });
}

export function POST(request: NextRequest): Promise<Response> {
  return serveScenario(request, { kind: 'collection' });
}
