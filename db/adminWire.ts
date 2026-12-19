// THE PARSED SCHEMA FOR THE ADMIN PANEL'S WRITES. What a
// `PATCH /api/admin/users` body has to be before db/roles.ts sees it.
//
// SAME RULE AS db/wire.ts, SMALLER SURFACE. That file's header carries the
// argument in full: parse, do not validate, and do not let
// constraint-violation-as-validation stand in for a schema on an
// internet-facing endpoint. This body has two possible shapes and one of them
// is a role name, so the whole parser is forty lines -- but it is the same
// forty lines that stop `{"role": {"toString": …}}` reaching a query, and the
// same reason the 400 it produces says nothing a driver wrote.
//
// UNDER `db/` RATHER THAN `app/`, like db/wire.ts, so it runs under bare
// `node file.ts` and db/portability.test.ts covers it: no parameter properties,
// no enums, `.ts` extensions on every import.
//
// EXACTLY ONE CHANGE KEY, AND THAT IS THE INTERESTING RULE. A body carrying
// both `role` and `revoked` would have to be applied in some order, and the
// order would decide whether the last-admin guard fires -- promote-then-revoke
// passes a guard that revoke-then-promote fails. Rather than pick an order and
// document it, the parser refuses the combination: one field, one change, one
// guard evaluation. The panel sends one at a time anyway.
//
// -------------------------------------------------------------------------
// THE TARGET `sub` IS IN THE BODY AND NOT IN THE URL
// -------------------------------------------------------------------------
//
// `PATCH /api/admin/users` with `{"sub": …}`, never
// `PATCH /api/admin/users/auth0|abc`. A `sub` identifies a person, and a URL is
// the least private part of a request: it reaches the access log of every
// proxy on the path, Vercel's own request log, the browser's history, and the
// `Referer` of anything the page then loads. A body reaches the handler and
// stops. This app's own rule -- no personal data in URL parameters -- and the
// reason `Referrer-Policy: no-referrer` is on every response the gate produces.
//
// It also means there is no dynamic route segment on the admin surface, which
// is worth having for a second reason: Next 16's `params` contract for a
// dynamic Route Handler could not be read from the vendored docs in this
// working copy (`node_modules/next/dist/docs/` is unreadable here), and the
// admin API is not where an unverified framework signature belongs.

import { isModuleLevel, type ModuleLevel } from './modules.ts';
import { isRole, type Role } from './roles.ts';

/** What the panel asked for, once it has been parsed. */
export type AdminEdit =
  | { readonly kind: 'role'; readonly role: Role }
  | { readonly kind: 'revoked'; readonly revoked: boolean }
  | { readonly kind: 'timelines'; readonly level: ModuleLevel };

/** An edit, and who it is about. */
export interface AdminRequest {
  readonly sub: string;
  readonly edit: AdminEdit;
}

export type AdminEditResult =
  | { readonly ok: true; readonly request: AdminRequest }
  | { readonly ok: false; readonly error: string };

/** A DELETE body: the target and nothing else. */
export type AdminTargetResult =
  | { readonly ok: true; readonly sub: string }
  | { readonly ok: false; readonly error: string };

/**
 * What a rejected body is told, and all it is told.
 *
 * IT NAMES THE CONTRACT, NOT THE INPUT. `db/wire.ts`'s `details` mints paths
 * and never quotes a submitted value; there is only one field here, so the
 * whole contract fits in the sentence and there is nothing to quote. An echo of
 * the submitted role would be a reflected-input surface for no benefit.
 */
export const INVALID_EDIT =
  'The request body must be {"sub": "<identifier>"} plus exactly one of ' +
  '{"role": "pending"|"viewer"|"editor"|"admin"}, {"revoked": true|false} or ' +
  '{"timelines": "none"|"read"|"write"}.';

/** What a rejected DELETE body is told. Same rule: the contract, never the input. */
export const INVALID_TARGET = 'The request body must be {"sub": "<identifier>"} and nothing else.';

/**
 * A JSON object, or `null` for anything else.
 *
 * `typeof null === 'object'`, and an array is an object too. Both are refused
 * before any property access, because `(null).role` throws and `[].role` is
 * `undefined` -- one of those is a 500 and the other is a confusing 400.
 */
function asRecord(body: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

/**
 * A non-empty `sub`, or `null`.
 *
 * TRIMMED AND LENGTH-CAPPED. An Auth0 `sub` is `<connection>|<id>` and is
 * short; this app must not care about its exact shape (that is the point of
 * `text PRIMARY KEY`), but it can refuse a megabyte of text before it becomes
 * a query parameter. `''` is refused because it would be a well-formed lookup
 * that matches nothing and reads, in a log, exactly like a real one.
 */
const MAX_SUB_LENGTH = 512;

function readSub(record: Record<string, unknown>): string | null {
  const sub = record['sub'];
  if (typeof sub !== 'string') return null;
  const trimmed = sub.trim();
  if (trimmed === '' || trimmed.length > MAX_SUB_LENGTH) return null;
  return trimmed;
}

/**
 * Parse an admin edit, or say the one sentence.
 *
 * TAKES THE RAW TEXT, not a parsed object, so `JSON.parse` throwing is this
 * function's problem rather than the caller's -- the same shape
 * `parseSnapshot` has, and for the same reason: there must be no path from a
 * body to a query that skips the narrowing.
 */
export function parseAdminEdit(body: string): AdminEditResult {
  const record = asRecord(body);
  if (record === null) return { ok: false, error: INVALID_EDIT };

  const sub = readSub(record);
  if (sub === null) return { ok: false, error: INVALID_EDIT };

  // See the header: `sub` plus exactly one change key, so there is no order for
  // the last-admin guard to depend on. An unknown key is refused rather than
  // ignored -- a silently dropped `{"rôle": "admin"}` is a change an admin
  // believes they made.
  if (Object.keys(record).length !== 2) return { ok: false, error: INVALID_EDIT };

  if (Object.hasOwn(record, 'role')) {
    const role = record['role'];
    // `isRole` is the same guard db/roles.ts uses to narrow a database value,
    // so the set of acceptable roles has exactly one definition.
    if (!isRole(role)) return { ok: false, error: INVALID_EDIT };
    return { ok: true, request: { sub, edit: { kind: 'role', role } } };
  }

  if (Object.hasOwn(record, 'revoked')) {
    const revoked = record['revoked'];
    // A strict boolean. `"true"`, `1` and `[]` are all truthy, and an admin who
    // typed one of them meant something they did not get.
    if (typeof revoked !== 'boolean') return { ok: false, error: INVALID_EDIT };
    return { ok: true, request: { sub, edit: { kind: 'revoked', revoked } } };
  }

  if (Object.hasOwn(record, 'timelines')) {
    const level = record['timelines'];
    // The module axis (db/modules.ts). Same single-change rule as the other two,
    // so a Timelines grant and a role change never share a body.
    if (!isModuleLevel(level)) return { ok: false, error: INVALID_EDIT };
    return { ok: true, request: { sub, edit: { kind: 'timelines', level } } };
  }

  return { ok: false, error: INVALID_EDIT };
}

/**
 * Parse a DELETE body: the target and nothing else.
 *
 * A SEPARATE PARSER RATHER THAN A `delete: true` VARIANT OF THE ONE ABOVE. The
 * two are different operations with different failure modes -- one is a column
 * update, the other reaches a second system irreversibly -- and folding them
 * into one body shape is how `{"sub": …, "role": "viewer", "delete": true}`
 * becomes a question somebody has to answer.
 */
export function parseAdminTarget(body: string): AdminTargetResult {
  const record = asRecord(body);
  if (record === null) return { ok: false, error: INVALID_TARGET };
  const sub = readSub(record);
  if (sub === null) return { ok: false, error: INVALID_TARGET };
  if (Object.keys(record).length !== 1) return { ok: false, error: INVALID_TARGET };
  return { ok: true, sub };
}
