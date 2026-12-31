// db/integrity.ts against a real migrated, seeded store: each invariant holds
// on a healthy database, each one is reported once its table is emptied, an
// unrecorded migration is not judged, and the store reports a broken invariant
// after the kind of write that caused the 2026-09-10 incident.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkMigrationEffects,
  describeIntegrityProblem,
  MIGRATION_EFFECTS,
  recordedEffects,
} from './integrity.ts';
import { StateStore } from './store.ts';

let store: StateStore;
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  store = await StateStore.open({ log: () => {} });
});

afterEach(async () => {
  await store.close();
  errors.mockRestore();
});

const integrityLines = (): string[] =>
  errors.mock.calls
    .map((c: unknown[]) => String(c[0]))
    .filter((line: string) => line.startsWith('[integrity]'));

describe('checkMigrationEffects', () => {
  it('finds nothing wrong with a freshly migrated, seeded store', async () => {
    expect(await checkMigrationEffects(store.db)).toEqual([]);
    expect(integrityLines()).toEqual([]);
  });

  it('judges every listed migration on a store that has recorded them all', async () => {
    expect((await recordedEffects(store.db)).map((e) => e.migration)).toEqual(
      MIGRATION_EFFECTS.map((e) => e.migration),
    );
  });

  it('reports an emptied roster while allocation cells remain (0003)', async () => {
    const [{ n }] = await store.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM allocation',
    );
    expect(n, 'the seed must hold cells for this test to mean anything').toBeGreaterThan(0);
    await store.db.query('DELETE FROM resource_quarter');
    expect(await checkMigrationEffects(store.db)).toEqual([
      {
        migration: '0003_resource_quarter',
        problem: '`resource_quarter` is empty while `allocation` holds cells',
      },
    ]);
  });

  it('does not report an empty roster when there are no cells either', async () => {
    await store.db.query('DELETE FROM resource_quarter');
    await store.db.query('DELETE FROM allocation');
    expect(await checkMigrationEffects(store.db)).toEqual([]);
  });

  it('reports a missing delivery_config row (0009)', async () => {
    await store.db.query('DELETE FROM delivery_config');
    expect((await checkMigrationEffects(store.db)).map((p) => p.migration)).toEqual([
      '0009_delivery_settings',
    ]);
  });

  it("reports a missing tl_workspace 'default' row (0011)", async () => {
    await store.db.query("DELETE FROM tl_workspace WHERE id = 'default'");
    expect((await checkMigrationEffects(store.db)).map((p) => p.migration)).toEqual([
      '0011_timelines',
    ]);
  });

  it('does not judge a migration the database has not recorded', async () => {
    await store.db.query('DELETE FROM delivery_config');
    await store.db.query("DELETE FROM schema_migrations WHERE id = '0009_delivery_settings'");
    expect(await checkMigrationEffects(store.db)).toEqual([]);
  });

  it('names tables in its log line, never values', () => {
    expect(describeIntegrityProblem({ migration: '0009_delivery_settings', problem: 'x' })).toBe(
      '[integrity] the effect of migration 0009_delivery_settings is gone: x',
    );
  });
});

describe('the store reports a broken invariant', () => {
  it('after a committed write that empties the roster, and still answers with the revision', async () => {
    const { data, revision } = await store.read();
    const next = await store.write({ ...data, resourceQuarters: [] }, revision);
    expect(next).toBe(revision + 1);
    expect(integrityLines()).toEqual([
      '[integrity] the effect of migration 0003_resource_quarter is gone: `resource_quarter` is empty while `allocation` holds cells',
    ]);
  });

  it('at open, when the database already lacks an effect', async () => {
    // Persisted, because "at open" needs a second start of the same database.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-integrity-'));
    try {
      const first = await StateStore.open({ dataDir, log: () => {} });
      await first.db.query('DELETE FROM delivery_config');
      await first.close();
      expect(integrityLines()).toEqual([]);

      const second = await StateStore.open({ dataDir, log: () => {} });
      await second.close();
      expect(integrityLines()).toEqual([
        '[integrity] the effect of migration 0009_delivery_settings is gone: `delivery_config` has no row',
      ]);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('never throws when the check itself cannot run', async () => {
    const { data, revision } = await store.read();
    await store.db.query('ALTER TABLE tl_workspace RENAME TO tl_workspace_gone');
    try {
      await expect(store.write(data, revision)).resolves.toBe(revision + 1);
      expect(integrityLines()).toEqual(['[integrity] the check could not run:']);
    } finally {
      await store.db.query('ALTER TABLE tl_workspace_gone RENAME TO tl_workspace');
    }
  });
});
