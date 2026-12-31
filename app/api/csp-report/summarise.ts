// The pure half of `/api/csp-report`: turning a parsed report into log lines.
//
// A SIBLING MODULE, NOT EXPORTS OF route.ts. Next's route-type check accepts
// only HTTP handlers and route segment config as a route file's exports, so a
// helper exported from route.ts fails `next build`. What is and is not logged
// is set out in route.ts's header.

export const MAX_REPORT_BYTES = 16 * 1024;
const MAX_REPORTS = 10;
const SAMPLE_CHARS = 40;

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
