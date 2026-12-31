/**
 * The browser's half of /api/scenarios (server/scenarios.ts has the routes and
 * who may call each). Thin: one function per route, typed answers, and every
 * stored plan run through the import migration chain before anything reads it.
 */

import type { AppState } from '@/domain/types';
import { migrate } from '@/state/migrations';

export const SCENARIOS_URL = '/api/scenarios';
const REV_HEADER = 'x-scenario-rev';

/** What a list shows. Mirrors db/scenarios.ts `ScenarioSummary`. */
export interface ScenarioSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
  readonly archived: boolean;
  readonly baseFingerprint: string;
  readonly rev: number;
  readonly appliedAt: string | null;
  readonly appliedBy: string | null;
  readonly appliedRevision: number | null;
}

/** A scenario with both plans, migrated to this build's schema. */
export interface Scenario extends ScenarioSummary {
  readonly base: AppState;
  readonly plan: AppState;
}

export type ApiResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

async function errorOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string') return body.error;
  } catch {
    // fall through
  }
  return `The server answered ${res.status}.`;
}

async function call<T>(
  input: string,
  init: RequestInit,
  read: (res: Response) => Promise<T>,
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(input, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init.headers },
      signal: init.signal ?? AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, status: res.status, error: await errorOf(res) };
    return { ok: true, value: await read(res) };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * A stored plan, migrated: the same chain an imported file goes through, so a
 * plan saved under an older schema reads under this one. Throws on a plan the
 * chain refuses, which only a hand-edited row could produce.
 */
export function readStoredPlan(raw: unknown): AppState {
  const result = migrate(raw);
  if (!result.ok || result.data === undefined)
    throw new Error(`stored scenario plan is not readable: ${result.errors?.[0] ?? ''}`);
  return result.data;
}

/** Turn the wire shape into a `Scenario`, migrating both documents. */
export function scenarioFromWire(
  wire: ScenarioSummary & { base: unknown; plan: unknown },
): Scenario {
  return { ...wire, base: readStoredPlan(wire.base), plan: readStoredPlan(wire.plan) };
}

export function listScenarios(includeArchived = false): Promise<ApiResult<ScenarioSummary[]>> {
  return call(
    `${SCENARIOS_URL}${includeArchived ? '?archived=1' : ''}`,
    { method: 'GET' },
    async (res) => ((await res.json()) as { scenarios: ScenarioSummary[] }).scenarios,
  );
}

export function fetchScenario(id: string): Promise<ApiResult<Scenario>> {
  return call(`${SCENARIOS_URL}/${encodeURIComponent(id)}`, { method: 'GET' }, async (res) =>
    scenarioFromWire(
      ((await res.json()) as { scenario: ScenarioSummary & { base: unknown; plan: unknown } })
        .scenario,
    ),
  );
}

export function createScenario(
  name: string,
  description: string,
): Promise<ApiResult<ScenarioSummary>> {
  return call(
    SCENARIOS_URL,
    { method: 'POST', body: JSON.stringify({ name, description }) },
    async (res) => ((await res.json()) as { scenario: ScenarioSummary }).scenario,
  );
}

export interface MetaPatch {
  readonly name?: string;
  readonly description?: string;
  readonly archived?: boolean;
}

/** The new revision, or the refusal (409 carries the stored revision in `error`'s place). */
export function patchScenario(
  id: string,
  rev: number,
  patch: MetaPatch,
): Promise<ApiResult<number>> {
  return call(
    `${SCENARIOS_URL}/${encodeURIComponent(id)}`,
    { method: 'PATCH', headers: { 'If-Match': String(rev) }, body: JSON.stringify(patch) },
    async (res) => Number(res.headers.get(REV_HEADER)),
  );
}

export function deleteScenario(id: string): Promise<ApiResult<true>> {
  return call(
    `${SCENARIOS_URL}/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    async () => true as const,
  );
}

/** Save an edited plan. The new revision; a 409 means someone else saved first. */
export function savePlan(id: string, rev: number, plan: AppState): Promise<ApiResult<number>> {
  return call(
    `${SCENARIOS_URL}/${encodeURIComponent(id)}/plan`,
    { method: 'PUT', headers: { 'If-Match': String(rev) }, body: JSON.stringify(plan) },
    async (res) => Number(res.headers.get(REV_HEADER)),
  );
}

/** Record an apply that the live save already committed, at that save's revision. */
export function recordApplied(id: string, revision: number): Promise<ApiResult<true>> {
  return call(
    `${SCENARIOS_URL}/${encodeURIComponent(id)}/applied`,
    { method: 'POST', body: JSON.stringify({ revision }) },
    async () => true as const,
  );
}
