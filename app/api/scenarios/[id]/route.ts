// One scenario: GET reads it with both documents (Quotations View); PATCH
// renames, describes or archives it and DELETE removes it (Quotations Edit).
// PATCH needs If-Match with the scenario's rev.

import type { NextRequest } from 'next/server';
import { serveScenario } from '../serve.ts';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context): Promise<Response> {
  return serveScenario(request, { kind: 'item', id: (await context.params).id });
}

export async function PATCH(request: NextRequest, context: Context): Promise<Response> {
  return serveScenario(request, { kind: 'item', id: (await context.params).id });
}

export async function DELETE(request: NextRequest, context: Context): Promise<Response> {
  return serveScenario(request, { kind: 'item', id: (await context.params).id });
}
