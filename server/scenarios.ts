/**
 * The /api/scenarios handler: a `Request` in, a `Response` out, no framework.
 * app/api/scenarios/** are three-line adapters over it; this is what the tests
 * drive. docs/design/2026-12-scenarios.md is the design.
 *
 *   GET    /api/scenarios                list (?archived=1 includes archived)   Quotations View
 *   POST   /api/scenarios                copy the live plan as a new scenario    Quotations Edit
 *   GET    /api/scenarios/:id            one scenario, both documents            Quotations View
 *   PATCH  /api/scenarios/:id            rename, describe, archive (If-Match)    Quotations Edit
 *   PUT    /api/scenarios/:id/plan       save the edited plan (If-Match)         Quotations Edit
 *   DELETE /api/scenarios/:id            delete                                  Quotations Edit
 *   POST   /api/scenarios/:id/applied    record an apply, write the audit line   Quotations Edit
 *
 * NO NEW PAGE KEY. Scenarios are part of Quotations. A scenario holds a full
 * copy of the Financials snapshot, so reading one discloses what View on any
 * Financials page already does; asking for Quotations View is not wider.
 *
 * APPLY IS NOT HERE. Applying a scenario changes the LIVE plan, and that goes
 * through `PUT /api/state` like any other edit, so its write scope (Edit on
 * every page the change touches), its revision 409 and its stale-schema 409
 * decide it, unchanged. `/applied` only records that it happened, after the
 * live save succeeded, and writes the audit line.
 *
 * THE ACCESS CHECK COMES FIRST, before the body is read: a refused request
 * costs no parse and no query.
 */

import type { PageGrants } from '../db/pageAccess.ts';
import { readCappedText } from '../db/cappedBody.ts';
import type { Queryable } from '../db/pg.ts';
import { failureReference } from '../db/reference.ts';
import {
  SCENARIO_DESCRIPTION_MAX,
  SCENARIO_NAME_MAX,
  createScenario,
  deleteScenario,
  listScenarios,
  markApplied,
  readScenario,
  updateScenario,
  type ScenarioPatch,
} from '../db/scenarios.ts';
import { assembleSnapshot, hasSnapshot } from '../db/snapshot.ts';
import { parseSnapshot } from '../db/wire.ts';
import { planFingerprint } from '../src/features/scenarios/engine/plan.ts';
import type { Access } from './auth/access.ts';
import { requirePage } from './auth/page-access.ts';

/** A plan is one snapshot (~124 KB live); a megabyte is eight of them. */
export const MAX_PLAN_BYTES = 1024 * 1024;
/** Metadata bodies: a name, a description, a flag. */
const MAX_META_BYTES = 8 * 1024;

export const REV_HEADER = 'x-scenario-rev';

export interface ScenarioContext {
  readonly access: Access;
  readonly grants: PageGrants;
  readonly db: Queryable;
  /** ISO now. A parameter so a test can pin it. */
  readonly now?: () => string;
  /** A fresh scenario id. A parameter so a test can pin it. */
  readonly newId?: () => string;
}

/** Which scenario resource a request addresses. */
export type ScenarioPath =
  | { readonly kind: 'collection' }
  | { readonly kind: 'item'; readonly id: string }
  | { readonly kind: 'plan'; readonly id: string }
  | { readonly kind: 'applied'; readonly id: string };

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

const notFound = () => json(404, { error: 'There is no such scenario.' });
const methodNotAllowed = (allow: string) =>
  json(405, { error: 'Method not allowed.' }, { Allow: allow });

function internalError(where: string, error: unknown): Response {
  const reference = failureReference();
  console.error(`[scenarios] ${where} failed (ref ${reference}):`, error);
  return json(500, { error: 'The server could not complete this request.', reference });
}

/** The `If-Match` revision, or null when absent or not a positive integer. */
function ifMatch(request: Request): number | null {
  const raw = request.headers.get('if-match');
  if (raw === null) return null;
  const n = Number(raw.replace(/^W\//, '').replace(/"/g, ''));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

/** The structured audit line for an apply. Identifiers only, never an email or a euro. */
export function logScenarioApplied(actor: string, scenario: string, revision: number): void {
  const entry = { event: 'scenario-applied', actor, scenario, revision };
  console.info(`[scenarios] applied ${JSON.stringify(entry)}`);
}

type Parsed<T> = { ok: true; value: T } | { ok: false; response: Response };

async function readJson(request: Request, maxBytes: number): Promise<Parsed<unknown>> {
  const body = await readCappedText(request, maxBytes);
  if (!body.ok) return { ok: false, response: json(413, { error: 'The request is too large.' }) };
  try {
    return { ok: true, value: JSON.parse(body.text) as unknown };
  } catch {
    return { ok: false, response: json(400, { error: 'body is not valid JSON' }) };
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Name and description rules, shared by create and patch. Messages name the field, never the value. */
function checkMeta(raw: Record<string, unknown>, requireName: boolean): Parsed<ScenarioPatch> {
  const patch: { name?: string; description?: string; archived?: boolean } = {};
  const bad = (error: string): Parsed<ScenarioPatch> => ({
    ok: false,
    response: json(400, { error }),
  });
  if (raw.name !== undefined || requireName) {
    if (typeof raw.name !== 'string') return bad('name must be a string');
    const name = raw.name.trim().replace(/\s+/g, ' ');
    if (name === '') return bad('name must not be empty');
    if (name.length > SCENARIO_NAME_MAX)
      return bad(`name must be at most ${SCENARIO_NAME_MAX} characters`);
    patch.name = name;
  }
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') return bad('description must be a string');
    const description = raw.description.trim();
    if (description.length > SCENARIO_DESCRIPTION_MAX)
      return bad(`description must be at most ${SCENARIO_DESCRIPTION_MAX} characters`);
    patch.description = description;
  }
  if (raw.archived !== undefined) {
    if (typeof raw.archived !== 'boolean') return bad('archived must be true or false');
    patch.archived = raw.archived;
  }
  return { ok: true, value: patch };
}

/** The handler. The caller has resolved `access` and `grants` for this request. */
export async function handleScenarioRequest(
  request: Request,
  path: ScenarioPath,
  ctx: ScenarioContext,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const reading = method === 'GET' || method === 'HEAD';
  const refused = requirePage(ctx.access, ctx.grants, 'estimates', reading ? 'view' : 'edit');
  if (refused !== null) return refused;
  if (ctx.access.status !== 'signed-in') return refused ?? json(401, {}); // narrowing only
  const sub = ctx.access.user.sub;
  const now = ctx.now ?? (() => new Date().toISOString());

  try {
    switch (path.kind) {
      case 'collection': {
        if (method === 'GET') {
          const includeArchived = new URL(request.url).searchParams.get('archived') === '1';
          return json(200, { scenarios: await listScenarios(ctx.db, { includeArchived }) });
        }
        if (method !== 'POST') return methodNotAllowed('GET, POST');
        const body = await readJson(request, MAX_META_BYTES);
        if (!body.ok) return body.response;
        if (!isRecord(body.value)) return json(400, { error: 'body is not a JSON object' });
        const meta = checkMeta(body.value, true);
        if (!meta.ok) return meta.response;
        if (!(await hasSnapshot(ctx.db)))
          return json(
            503,
            { error: 'The Financials data has not been loaded into this deployment yet.' },
            { 'Retry-After': '2' },
          );
        const live = (await assembleSnapshot(ctx.db)).data;
        const id = (ctx.newId ?? (() => globalThis.crypto.randomUUID()))();
        const created = await createScenario(ctx.db, {
          id,
          name: meta.value.name!,
          description: meta.value.description ?? '',
          sub,
          at: now(),
          live,
          fingerprint: planFingerprint(live),
        });
        return json(201, { scenario: created }, { [REV_HEADER]: String(created.rev) });
      }

      case 'item': {
        if (method === 'GET') {
          const found = await readScenario(ctx.db, path.id);
          return found === null
            ? notFound()
            : json(200, { scenario: found }, { [REV_HEADER]: String(found.rev) });
        }
        if (method === 'PATCH') {
          const rev = ifMatch(request);
          if (rev === null)
            return json(428, { error: 'If-Match with the scenario revision is required.' });
          const body = await readJson(request, MAX_META_BYTES);
          if (!body.ok) return body.response;
          if (!isRecord(body.value)) return json(400, { error: 'body is not a JSON object' });
          const meta = checkMeta(body.value, false);
          if (!meta.ok) return meta.response;
          return answerWrite(await updateScenario(ctx.db, path.id, rev, meta.value, sub, now()));
        }
        if (method === 'DELETE') {
          return (await deleteScenario(ctx.db, path.id))
            ? new Response(null, { status: 204 })
            : notFound();
        }
        return methodNotAllowed('GET, PATCH, DELETE');
      }

      case 'plan': {
        if (method !== 'PUT') return methodNotAllowed('PUT');
        const rev = ifMatch(request);
        if (rev === null)
          return json(428, { error: 'If-Match with the scenario revision is required.' });
        const body = await readCappedText(request, MAX_PLAN_BYTES);
        if (!body.ok) return json(413, { error: 'The plan is larger than a scenario can be.' });
        // The same parser PUT /api/state uses: a scenario plan is a snapshot.
        const parsed = parseSnapshot(body.text);
        if (!parsed.ok)
          return json(400, { error: 'The plan is not a valid snapshot.', errors: parsed.errors });
        return answerWrite(
          await updateScenario(ctx.db, path.id, rev, { plan: parsed.data }, sub, now()),
        );
      }

      case 'applied': {
        if (method !== 'POST') return methodNotAllowed('POST');
        const body = await readJson(request, MAX_META_BYTES);
        if (!body.ok) return body.response;
        const revision = isRecord(body.value) ? body.value.revision : undefined;
        if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0)
          return json(400, {
            error: 'revision must be the live store revision the apply produced',
          });
        if (!(await markApplied(ctx.db, path.id, sub, now(), revision))) return notFound();
        logScenarioApplied(sub, path.id, revision);
        return json(200, { ok: true });
      }
    }
  } catch (error) {
    return internalError(`${method} ${path.kind}`, error);
  }
}

function answerWrite(result: Awaited<ReturnType<typeof updateScenario>>): Response {
  if (result.status === 'missing') return notFound();
  if (result.status === 'conflict')
    return json(
      409,
      { error: 'Someone else changed this scenario first.', rev: result.rev },
      { [REV_HEADER]: String(result.rev) },
    );
  return json(200, { rev: result.rev }, { [REV_HEADER]: String(result.rev) });
}
