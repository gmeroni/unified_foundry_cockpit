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

export const MAX_REPORT_BYTES = 16 * 1024;
const MAX_REPORTS = 10;
const SAMPLE_CHARS = 40;

const ACCEPTED_TYPES = ['application/reports+json', 'application/csp-report'];

const NO_CONTENT = (): Response => new Response(null, { status: 204 });

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

const FIELD_CHARS = 80;

/** A value safe for one log line: capped, then JSON-escaped (newlines, quotes, control characters), without the quotes. */
function clean(value: string, max = FIELD_CHARS): string {
  return JSON.stringify(value.slice(0, max))
    .slice(1, -1)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Origin of a URL, or the bare keyword (`inline`, `eval`, `data`) when it is not one. Never a path or query. */
function originOf(raw: string | undefined): string {
  if (raw === undefined || raw === '') return '-';
  try {
    const u = new URL(raw);
    return u.origin === 'null' ? u.protocol : u.origin;
  } catch {
    return clean(raw, 20);
  }
}

function pathOf(raw: string | undefined): string {
  if (raw === undefined || raw === '') return '-';
  try {
    return clean(new URL(raw).pathname, 200);
  } catch {
    return '-';
  }
}

/** One line for one violation, from either wire format's body object. */
export function summarise(body: Record<string, unknown>, documentUrl?: string): string {
  const directive =
    str(body['effectiveDirective']) ??
    str(body['effective-directive']) ??
    str(body['violated-directive']) ??
    '-';
  const blocked = originOf(str(body['blockedURL']) ?? str(body['blocked-uri']));
  const doc = pathOf(str(body['documentURL']) ?? str(body['document-uri']) ?? documentUrl);
  const sample = str(body['sample']) ?? str(body['script-sample']);
  const tail = sample ? ` sample=${JSON.stringify(sample.slice(0, SAMPLE_CHARS))}` : '';
  return `[csp] ${clean(directive)} blocked=${blocked} doc=${doc}${tail}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The summaries a parsed payload carries, whichever format it came in. */
export function summariseAll(payload: unknown): string[] {
  const out: string[] = [];
  if (Array.isArray(payload)) {
    for (const item of payload.slice(0, MAX_REPORTS)) {
      if (isRecord(item) && isRecord(item['body'])) {
        out.push(summarise(item['body'], str(item['url'])));
      }
    }
  } else if (isRecord(payload) && isRecord(payload['csp-report'])) {
    out.push(summarise(payload['csp-report']));
  }
  return out;
}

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
