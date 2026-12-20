/**
 * Module-level authorisation: may this request use Timelines, and how?
 *
 * BESIDE ./access.ts, NOT INSIDE IT. ./access.ts answers "who is this, and what
 * cockpit role do they hold"; this file answers the second axis, the per-module
 * grant in db/modules.ts. Keeping it apart means no existing cockpit check
 * changes shape, and a reviewer can read the whole module rule in one place.
 *
 * THE RULE.
 *   * Admin role            -> write on every module, whatever the table says.
 *   * Signed-in, any role   -> the stored grant (absent = none). INCLUDING
 *     `pending`: a person an admin has granted Timelines but not the cockpit is
 *     exactly "pending + timelines read/write", and ./access.ts's pageOutcome
 *     would send them to /no-access, which is why modulePageOutcome exists.
 *   * Revoked, anonymous, wrong method, unavailable -> none.
 *
 * READ PER REQUEST. Nothing caches a level, so revoking a grant bites on the
 * next request, as revoking a role does.
 *
 * ONE REFUSAL BODY. A refusal here answers exactly as requireAccess does --
 * the same statuses, the same single sentence -- so a client cannot tell a
 * missing grant from a missing role.
 */

import { atLeast } from '../../db/roles.ts';
import {
  moduleAtLeast,
  readModuleLevel,
  type ModuleId,
  type ModuleLevel,
} from '../../db/modules.ts';
import { DENIED_PATH, NO_ACCESS_PATH, SIGN_IN_PATH, UNAUTHENTICATED_ERROR } from './auth0.ts';
import { accessStatusCode, type Access, type PageOutcome, type StoreProvider } from './access.ts';

/** The level this access holds on `module`. Reads the grant row when it has to. */
export async function moduleLevelOf(
  access: Access,
  module: ModuleId,
  openStore: StoreProvider,
): Promise<ModuleLevel> {
  if (access.status !== 'signed-in') return 'none';
  if (access.user.role === 'admin') return 'write';
  const { db } = await openStore();
  return readModuleLevel(db, access.user.sub, module);
}

/** Cockpit role at least viewer: may see quotations, Work Orders and burn. */
export function canReadCockpit(access: Access): boolean {
  return access.status === 'signed-in' && atLeast(access.user.role, 'viewer');
}

export function isAdminAccess(access: Access): boolean {
  return access.status === 'signed-in' && access.user.role === 'admin';
}

/**
 * `null` when the request may proceed; otherwise the refusal Response, shaped
 * exactly like requireAccess's (401 / 403 / 503 with Retry-After, one body).
 * A signed-in person without the level gets 403.
 */
export function requireModule(
  access: Access,
  held: ModuleLevel,
  required: Exclude<ModuleLevel, 'none'>,
): Response | null {
  if (access.status === 'signed-in' && moduleAtLeast(held, required)) return null;
  const status = accessStatusCode(access);
  return new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(status === 503 ? { 'Retry-After': '2' } : {}),
    },
  });
}

/** As requireModule, and additionally the cockpit role (for quotations and burn). */
export function requireModuleAndCockpit(
  access: Access,
  held: ModuleLevel,
  required: Exclude<ModuleLevel, 'none'>,
): Response | null {
  const refused = requireModule(access, held, required);
  if (refused !== null) return refused;
  if (canReadCockpit(access)) return null;
  return new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
    status: 403,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/**
 * The page-side decision for a module page. Unlike pageOutcome, a `pending`
 * user WITH a grant is allowed; `pending` without one goes to the approval
 * page; any other role without one is refused in place.
 */
export function modulePageOutcome(
  access: Access,
  held: ModuleLevel,
  required: Exclude<ModuleLevel, 'none'>,
): PageOutcome {
  switch (access.status) {
    case 'unavailable':
      return { kind: 'unavailable' };
    case 'anonymous':
      return { kind: 'redirect', to: SIGN_IN_PATH };
    case 'wrong-method':
      return { kind: 'redirect', to: DENIED_PATH };
    case 'revoked':
      return { kind: 'redirect', to: NO_ACCESS_PATH };
    case 'signed-in':
      if (moduleAtLeast(held, required)) return { kind: 'allow', user: access.user };
      return access.user.role === 'pending'
        ? { kind: 'redirect', to: NO_ACCESS_PATH }
        : { kind: 'forbidden' };
  }
}
