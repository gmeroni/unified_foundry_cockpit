// `/api/plans`, mounted. The logic is db/sources.ts; the AUTHORISATION and the
// body cap are here, as app/api/state/route.ts keeps its own.
//
//   GET   the latest plan export and DevOps extract, and up to 26 of each        viewer
//   POST  append one parsed import; 201 `{ import }`, or 200 `{ duplicate: true }` editor
//
// THE IMPORTS ARE NOT THE SNAPSHOT, so none of this touches /api/state, its
// revision or its lock: an upload cannot 409 a person's autosave and an
// autosave cannot erase an upload (db/migrations/0008_plans.sql).
//
// THE ROLE IS REQUIRED BEFORE THE BODY IS READ. A viewer's POST is a 403 having
// read nothing, so it never reaches the parser or the database -- the property
// app/api/state/route.ts documents for PUT, and the reason `requireAccess` is the
// first thing `post` does.
//
// THE CAP IS ON BYTES ACTUALLY READ, NOT ON `Content-Length`. That header is the
// client's claim: a chunked body has none, and a dishonest one understates it.
// `readCapped` counts what arrives and stops reading at MAX_BODY_BYTES, so the
// worst a client can cost this route is 2 MB of buffer. A header that already
// admits to being too large is refused without reading anything. Over the cap is
// 413, the status that says exactly that; the rest of the refusals are 400.
//
// ERRORS NAME A PATH, NEVER A VALUE (db/sources.ts). A database failure is the
// redacted 500 with a reference, as db/api.ts answers one.

import type { NextRequest } from 'next/server';
import { failureReference } from '../../../db/reference.ts';
import { insertSourceImport, parsePlanSourceUpload, readPlanSources } from '../../../db/sources.ts';
import { accessUser, type Access } from '../../../server/auth/access.ts';
import { apiAccess, openStore } from '../../../server/auth/guard.ts';
import { refusal, requirePage } from '../../../server/auth/page-access.ts';
import { apiGrants } from '../../../server/auth/page-guard.ts';

export const dynamic = 'force-dynamic';

/** 2 MB, the cap the contract states. A real plan export is a few hundred KB. */
// NOT exported: a Next route file may export only handlers and config.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** The redacted 500: the reference goes to the client, the cause to the log. */
function internalError(where: string, error: unknown): Response {
  const reference = failureReference();
  console.error(`[plans] ${where} failed (ref ${reference}):`, error);
  return json(500, {
    error: 'The server could not complete this request.',
    reference,
  });
}

type Body = { ok: true; text: string } | { ok: false; response: Response };

const TOO_LARGE = (): Response =>
  json(413, { error: `The upload is larger than ${MAX_BODY_BYTES / (1024 * 1024)} MB.` });

/** The request body as text, or the 413 for one past the cap. Counts bytes as they arrive. */
async function readCapped(request: NextRequest): Promise<Body> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, response: TOO_LARGE() };
  }
  if (request.body === null) return { ok: true, text: '' };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, response: TOO_LARGE() };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

/**
 * Delivery Monitor's own data: view to read it, edit to import into it.
 *
 * ANONYMOUS AND THE OTHER REFUSALS ARE DECIDED BEFORE ANY GRANT IS READ, so a
 * stranger's request opens no store. A signed-in one reads its grants first.
 */
async function requireMonitor(
  access: Access,
  need: 'view' | 'edit',
  where: string,
): Promise<Response | null> {
  if (access.status !== 'signed-in') return refusal(access);
  const gate = await apiGrants(access, where);
  if (!gate.ok) return gate.response;
  return requirePage(access, gate.grants, 'delivery_monitor', need);
}

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/plans');
  const refused = await requireMonitor(access, 'view', 'GET /api/plans');
  if (refused !== null) return refused;
  try {
    return json(200, await readPlanSources((await openStore()).db));
  } catch (error) {
    return internalError('GET', error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'POST /api/plans');
  const refused = await requireMonitor(access, 'edit', 'POST /api/plans');
  if (refused !== null) return refused;

  const body = await readCapped(request);
  if (!body.ok) return body.response;

  let raw: unknown;
  try {
    raw = JSON.parse(body.text);
  } catch {
    // Not the parser's own message: V8 quotes the offending fragment.
    return json(400, { error: 'body is not valid JSON' });
  }
  const parsed = parsePlanSourceUpload(raw);
  if (!parsed.ok) return json(400, { error: 'invalid upload', details: parsed.errors });

  try {
    const { db } = await openStore();
    const result = await insertSourceImport(db, parsed.upload, {
      importedBy: accessUser(access)?.sub ?? null,
    });
    return result.duplicate ? json(200, { duplicate: true }) : json(201, { import: result.import });
  } catch (error) {
    return internalError('POST', error);
  }
}
