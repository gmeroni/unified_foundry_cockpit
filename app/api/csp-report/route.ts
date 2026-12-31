// `/api/csp-report`: where the browser sends Content-Security-Policy violations.
//
// Named by `Reporting-Endpoints: csp-endpoint="/api/csp-report"` and the CSP's
// `report-to csp-endpoint` (server/auth/gate.ts). The endpoint is same-origin,
// so the gate would authenticate it like every other `/api/` path -- but browsers
// send reports WITHOUT cookies, so the gate lets exactly POST with a reports
// content type through unauthenticated (`isCspReportRequest`). Because anyone on
// the internet can therefore reach this file: the body is capped while it is
// read, every logged value is escaped and length-capped (one line per report, no
// log injection), and nothing is written to any store.
//
// POST ONLY. Next answers 405 for the methods that are not exported.
//
// TWO WIRE FORMATS. The Reporting API sends `application/reports+json`, an
// ARRAY of `{ type, url, body }`; the legacy `report-uri` sends
// `application/csp-report`, ONE `{ "csp-report": { ... } }`. Anything else is 415.
//
// WHAT IS LOGGED, AND WHAT IS NOT. One `console.warn` line per violation: the
// directive, the ORIGIN of the blocked URI (or its keyword, e.g. `inline`), and
// the document PATH. Never a query string -- a path in this app names a client
// engagement and a query can carry anything -- and never more than 40 characters
// of `sample`, which is page source. The body is capped at 16 KB and a body
// that is not JSON is dropped silently: this endpoint is a sink, not an API.
// Always 204, so a report is never retried and the endpoint never becomes an
// oracle for what is malformed.

import type { NextRequest } from 'next/server';
import { MAX_REPORT_BYTES, summariseAll } from './summarise.ts';

const ACCEPTED_TYPES = ['application/reports+json', 'application/csp-report'];

const NO_CONTENT = (): Response => new Response(null, { status: 204 });

export async function POST(request: NextRequest): Promise<Response> {
  const type =
    (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ACCEPTED_TYPES.includes(type)) return new Response(null, { status: 415 });

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_REPORT_BYTES) {
    return new Response(null, { status: 413 });
  }

  // Read at most the cap, whatever Content-Length claimed (or omitted).
  const reader = request.body?.getReader();
  if (!reader) return NO_CONTENT();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REPORT_BYTES) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    chunks.push(value);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    return NO_CONTENT();
  }
  for (const line of summariseAll(payload)) console.warn(line);
  return NO_CONTENT();
}
