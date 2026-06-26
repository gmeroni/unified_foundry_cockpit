import { CURRENT_SCHEMA_VERSION } from '../domain/defaults';
import type { AppState } from '../domain/types';
import { validateAppState } from './validation';

/** Outcome of a migration attempt. */
export interface MigrationResult {
  ok: boolean;
  data?: AppState;
  error?: string;
}

/**
 * A single forward migration step. `fn` receives the raw state at version `from`
 * and returns the raw state at version `to` (it must set `schemaVersion = to`).
 */
interface MigrationStep {
  from: number;
  to: number;
  fn: (raw: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * Ordered migration chain. v1 is current, so the chain is empty for now — add
 * steps here (e.g. `{ from: 1, to: 2, fn }`) when bumping the schema. Steps are
 * applied in order, each picking up where the previous left off.
 */
const MIGRATIONS: ReadonlyArray<MigrationStep> = [];

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Bring a raw, possibly-older state object up to the current schema version,
 * then validate it.
 *
 * - Equal version + valid shape -> returned as-is.
 * - Newer version -> refused (the app is too old to read it).
 * - Older version -> run the ordered migration chain, then validate.
 * - Anything that fails validation or lacks a numeric version -> refused.
 */
export function migrate(raw: unknown): MigrationResult {
  if (!isObject(raw)) {
    return { ok: false, error: 'State must be an object.' };
  }

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    return { ok: false, error: 'State is missing a numeric schemaVersion.' };
  }

  if (version > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `file is from a newer version (v${version}); upgrade the app`,
    };
  }

  // Apply the ordered chain from the file's version up to current.
  let current: Record<string, unknown> = raw;
  let cursor = version;
  while (cursor < CURRENT_SCHEMA_VERSION) {
    const step = MIGRATIONS.find((m) => m.from === cursor);
    if (step === undefined) {
      return {
        ok: false,
        error: `no migration path from v${cursor} to v${CURRENT_SCHEMA_VERSION}`,
      };
    }
    current = step.fn(current);
    cursor = step.to;
  }

  const shape = validateAppState(current);
  if (!shape.ok) {
    return { ok: false, error: shape.errors.join(' ') };
  }

  // Normalize `meta` so a hand-edited/older file that omits it can't corrupt
  // state on the first mutation (touch() spreads prev.meta). `meta` is cosmetic,
  // so we backfill rather than reject.
  const data = current as unknown as AppState;
  const now = new Date().toISOString();
  const rawMeta = isObject(current.meta) ? current.meta : {};
  data.meta = {
    appName: typeof rawMeta.appName === 'string' ? rawMeta.appName : 'Resource & Budget Cockpit',
    createdAt: typeof rawMeta.createdAt === 'string' ? rawMeta.createdAt : now,
    updatedAt: typeof rawMeta.updatedAt === 'string' ? rawMeta.updatedAt : now,
  };

  return { ok: true, data };
}
