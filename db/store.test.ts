// The store's bootstrap and its optimistic-concurrency contract.
//
// The two-tab scenario is the reason this layer exists: before it, each tab PUT
// its whole snapshot with no version, so whichever saved last silently erased
// the other's work. The Postgres port made that guarantee stronger rather than
// different -- the revision is compared on a LOCKED row now -- so these tests
// are the same tests, awaited.
//
// No connection string, so every store here is an embedded PGlite database: no
// service, no account, no network, in CI or on a plane.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataDirLockedError } from './pg.ts';
import {
  EMPTY_STORE_REMEDY,
  EmptyStoreError,
  isEmptyStoreError,
  isStaleSchemaError,
  shouldAutoSeed,
  StaleRevisionError,
  StaleSchemaError,
  StateStore,
} from './store.ts';
import { seedState } from '../src/state/seed';

const newStore = (): Promise<StateStore> => StateStore.open({ log: () => {} });

describe('bootstrap', () => {
  it('seeds a brand-new database from db/seed.sql', async () => {
    const store = await newStore();
    expect(await store.has()).toBe(true);
    expect((await store.read()).data.projects.length).toBe(seedState().projects.length);
    await store.close();
  });

  // The only test here that persists to disk, because it is the only one asking
  // what happens on the SECOND start against the same store. An explicit
  // timeout: it boots PGlite twice against a real directory, and materialising
  // its filesystem is slower than the in-memory case by more than the 5s default.
  it('does not re-bootstrap a database that already holds a snapshot', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-pg-'));
    try {
      const first = await StateStore.open({ dataDir, log: () => {} });
      const edited = (await first.read()).data;
      edited.projects[0]!.name = 'Edited';
      await first.write(edited);
      const revision = await first.revision();
      await first.close();

      const second = await StateStore.open({ dataDir, log: () => {} });
      expect(await second.revision()).toBe(revision);
      expect((await second.read()).data.projects[0]!.name).toBe('Edited');
      await second.close();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);

  // THE MEASUREMENT THIS BRANCH EXISTS FOR, run forwards. data/README.md claimed
  // for two phases that PGlite locks its own directory; it does not. Two
  // concurrent opens of one dataDir both succeeded, both ran db/seed.sql, and
  // became TWO INDEPENDENT DATABASES: `a.write()` returned a new revision that
  // `b.read()` could not see, and reopening the directory afterwards did not
  // find the committed write at all -- on the run that opened this branch, the
  // reopen did not even get that far, it aborted the WASM runtime with
  // `RuntimeError: Aborted()`. Nothing was logged at any point.
  //
  // The refusal is only half of what this asserts. A guard that refused BOTH
  // openers, or that left the winner's database damaged, would pass a test that
  // only checked for the error -- so the surviving store is made to commit a
  // write, and the write is read back through a THIRD open after everything has
  // closed. That last read is the assertion the old behaviour could not
  // survive.
  //
  // DETERMINISTIC, despite being a race. Which opener wins is arbitrary; that
  // exactly one does is not -- the claim is `fs.openSync(file, 'wx')`, which is
  // synchronous, so the loser cannot interleave inside the winner's create.
  it('refuses a second opener of one directory, and the first keeps its writes', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-pg-solo-'));
    try {
      const opens = await Promise.allSettled([
        StateStore.open({ dataDir, log: () => {} }),
        StateStore.open({ dataDir, log: () => {} }),
      ]);
      const winners = opens.filter((r) => r.status === 'fulfilled');
      expect(winners).toHaveLength(1);
      const refusal = opens.find((r) => r.status === 'rejected')?.reason;
      expect(refusal).toBeInstanceOf(DataDirLockedError);
      // AND IT SAYS THE RIGHT THING, which is not a stylistic extra here. Both
      // openers are this process, so the generic "pid N has it open, stop that
      // process" would be naming US -- and the removal command that goes with it
      // would tell the reader to delete a lockfile the surviving store is
      // holding, which re-opens the hazard by hand. The one branch that knows it
      // is looking at its own pid is the one branch that can say so.
      expect((refusal as Error).message).toContain('this process already has it open');
      expect((refusal as Error).message).toContain('Do NOT remove');

      const survivor = winners[0]!.value;
      const edited = (await survivor.read()).data;
      edited.projects[0]!.name = 'Written by the store that held the lock';
      const revision = await survivor.write(edited);
      await survivor.close();

      const reopened = await StateStore.open({ dataDir, log: () => {} });
      expect(await reopened.revision()).toBe(revision);
      expect((await reopened.read()).data.projects[0]!.name).toBe(
        'Written by the store that held the lock',
      );
      await reopened.close();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// The seed POLICY: who is allowed to fill an empty store
// ---------------------------------------------------------------------------
//
// `bootstrap` used to fill ANY empty store from db/seed.sql. That is right for
// the embedded database every test above uses, and wrong for a configured one:
// a production Neon branch that happened to be empty acquired the eight-project
// DEMO dataset without anyone asking, and eight projects with plausible euro
// figures render exactly like a working deployment. The rule is now
// `shouldAutoSeed` -- embedded yes, configured no.
//
// TWO KINDS OF TEST, and both are needed. The rule itself is a pure function and
// is tested as one, exhaustively, below. But a pure test of a policy proves
// nothing about whether the code CONSULTS it -- that is the shape of guard that
// passes before and after its own fix. So the store is driven through both
// branches for real: the refusal here, and the seed by every `newStore()` above.
//
// THE DEFAULT FOR A `databaseUrl` IS NOT TESTED HERE, on purpose. Reaching it
// needs a real Postgres, and this file has none by design. db/concurrency.test.ts
// covers it against the CI service container, and its tripwire fails if that is
// skipped. `autoSeed: false` is how the refusal becomes reachable from a test
// that runs on a plane: same code path, same error, only the source of the
// boolean differs.
describe('the seed policy', () => {
  it('refuses an empty store it is not allowed to seed, and says how data arrives', async () => {
    await expect(StateStore.open({ autoSeed: false, log: () => {} })).rejects.toThrow(
      EmptyStoreError,
    );
  });

  it('names a Neon restore, because a refusal nobody can act on is just a wall', async () => {
    // The refusal's whole second job. `EMPTY_STORE_REMEDY` is also the one piece
    // of a boot failure src/components/Boot.tsx renders instead of hiding behind
    // a reference, so this text is what a human actually reads.
    const error = await StateStore.open({ autoSeed: false, log: () => {} }).then(
      (store) => store.close().then(() => undefined),
      (e: unknown) => e,
    );
    expect(isEmptyStoreError(error)).toBe(true);
    expect((error as Error).message).toContain('Neon point-in-time restore');
    expect((error as Error).message).toBe(EMPTY_STORE_REMEDY);
  });

  it('leaves the database EMPTY when it refuses', async () => {
    // "Empty", not "untouched", which the title used to say and the body never
    // claimed: `openDb` runs the migrations BEFORE `bootstrap` is reached, so a
    // refused open leaves a fully migrated schema behind. That is fine and is not
    // what the refusal is about.
    //
    // NOT the same assertion as "open() threw", and this is the one that matters:
    // a refusal that had already run half of db/seed.sql would be worse than no
    // refusal at all. Checked through a store that IS allowed to open the same
    // directory afterwards, because a refused `open()` hands back nothing to ask.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-pg-refuse-'));
    try {
      await expect(StateStore.open({ dataDir, autoSeed: false, log: () => {} })).rejects.toThrow(
        EmptyStoreError,
      );

      const reopened = await StateStore.open({ dataDir, autoSeed: false, log: () => {} }).then(
        () => 'opened',
        (e: unknown) => e,
      );
      // Still empty, so still refused: had the first attempt seeded anything,
      // `has()` would now be true and this second open would succeed.
      expect(isEmptyStoreError(reopened)).toBe(true);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('opens normally once the store holds a snapshot, even with autoSeed off', async () => {
    // The counter-test, and the reason the rule is `autoSeed` rather than
    // `readOnly`: the refusal is about FILLING an empty store, not about opening a
    // populated one. A production server must start against a database that has
    // data -- that is the entire point of Phase 4 -- so a rule that refused any
    // store it may not seed would have shipped a deployment that never boots.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-pg-seeded-'));
    try {
      const seeded = await StateStore.open({ dataDir, log: () => {} });
      expect(await seeded.has()).toBe(true);
      await seeded.close();

      const strict = await StateStore.open({ dataDir, autoSeed: false, log: () => {} });
      expect(await strict.has()).toBe(true);
      expect((await strict.read()).data.projects.length).toBe(seedState().projects.length);
      await strict.close();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);

  describe('shouldAutoSeed, as a rule', () => {
    // Exhaustive over the option shapes that reach it, because the DEFAULT is
    // the whole safety property and a default is exactly what nobody writes a
    // test for.
    it('says yes to the embedded store, in memory or on disk', () => {
      expect(shouldAutoSeed({})).toBe(true);
      expect(shouldAutoSeed({ dataDir: '/tmp/anything' })).toBe(true);
    });

    it('says NO to any configured database, which is the point', () => {
      expect(shouldAutoSeed({ databaseUrl: 'postgres://u:p@example.invalid/db' })).toBe(false);
      // Including one that also names a dataDir. db/pg.ts ignores `dataDir` when
      // `databaseUrl` is set, so a rule that looked at `dataDir` first would seed
      // the Postgres it is connected to.
      expect(
        shouldAutoSeed({ databaseUrl: 'postgres://u:p@example.invalid/db', dataDir: '/tmp/x' }),
      ).toBe(false);
    });

    it('takes an explicit answer over the default, in both directions', () => {
      // `true` has one caller -- db/concurrency.test.ts, whose subject is the
      // seed path itself. `false` has one -- this file. Both are arguments in
      // test files, which is why no env var and no deployment setting can grant
      // the exemption.
      expect(
        shouldAutoSeed({ databaseUrl: 'postgres://u:p@example.invalid/db', autoSeed: true }),
      ).toBe(true);
      expect(shouldAutoSeed({ autoSeed: false })).toBe(false);
    });
  });
});

describe('schema checking — the incident of 2026-09-10', () => {
  // A tab open since before a migration autosaved over its backfill. `revision`
  // could not catch it: that tab had been reading and writing all along, so its
  // revision was CURRENT. Being behind on SCHEMA is a different kind of stale.
  //
  // The damage came from writeSnapshot's shape, not from anything exotic: it
  // DELETEs every table in CLEAR_ORDER and re-INSERTs from the AppState it is
  // handed, so a snapshot that predates a table deletes that table's rows and
  // inserts nothing back. In production that was 31 `resource_quarter` rows, and
  // the Team Capacity view then read "Headcount 0" above 11.75 FTE of supply.
  let store: StateStore;

  beforeAll(async () => {
    store = await newStore();
  });

  afterAll(async () => {
    await store.close();
  });

  it('refuses a snapshot older than the store, and keeps the rows it would erase', async () => {
    const { data, revision } = await store.read();
    expect(data.resourceQuarters.length, 'fixture must have memberships').toBeGreaterThan(0);

    // Exactly the shape of the tab that caused it: current revision, correct in
    // every other respect, one schema version behind, and no `resourceQuarters`.
    const stale = { ...data, schemaVersion: data.schemaVersion - 1, resourceQuarters: [] };

    await expect(store.write(stale, revision)).rejects.toThrow(StaleSchemaError);

    // The rows are still there. This is the assertion that would have failed
    // before the guard, and it is the whole point of the guard.
    const after = await store.read();
    expect(after.data.resourceQuarters).toEqual(data.resourceQuarters);
    expect(after.revision, 'a refused write must not bump the revision').toBe(revision);
  });

  it('reports both versions, so the client knows which way it is behind', async () => {
    const { data, revision } = await store.read();
    try {
      await store.write({ ...data, schemaVersion: data.schemaVersion - 2 }, revision);
      expect.unreachable('expected a StaleSchemaError');
    } catch (e) {
      expect(e).toBeInstanceOf(StaleSchemaError);
      expect((e as StaleSchemaError).clientSchema).toBe(data.schemaVersion - 2);
      expect((e as StaleSchemaError).storeSchema).toBe(data.schemaVersion);
    }
  });

  it('accepts the CURRENT schema version, which is the ordinary case', async () => {
    const { data, revision } = await store.read();
    await expect(store.write(data, revision)).resolves.toBeTypeOf('number');
  });

  it('accepts a NEWER schema version — this guard is one-directional', async () => {
    // A client ahead of the store is a deploy in progress, not data loss: its
    // snapshot carries every table the store knows plus fields the store does
    // not yet have columns for. db/wire.ts is what rejects unknown shapes; this
    // check is only about a client that would DELETE something.
    const { data, revision } = await store.read();
    await expect(
      store.write({ ...data, schemaVersion: data.schemaVersion + 1 }, revision),
    ).resolves.toBeTypeOf('number');
  });

  it('is recognised across duplicated module graphs, like its revision sibling', () => {
    // Same reason isStaleRevisionError exists: Next compiles db/store.ts twice,
    // so `instanceof` fails across the two copies and the 409 would fall through
    // to a 400 — which persistence.ts re-sends forever.
    const foreign = Object.assign(new Error('stale schema'), {
      name: 'StaleSchemaError',
      clientSchema: 9,
      storeSchema: 10,
    });
    expect(isStaleSchemaError(foreign)).toBe(true);
    expect(isStaleSchemaError(new Error('nope'))).toBe(false);
    expect(isStaleSchemaError({ name: 'StaleSchemaError' })).toBe(false);
  });
});

describe('revision checking', () => {
  // One store for the whole block: every test below establishes the revision it
  // cares about by reading it first, so none of them depends on starting at 0.
  let store: StateStore;

  beforeAll(async () => {
    store = await newStore();
  });

  afterAll(async () => {
    await store.close();
  });

  it('bumps the revision on every write', async () => {
    const start = await store.revision();
    expect(await store.write((await store.read()).data)).toBe(start + 1);
    expect(await store.write((await store.read()).data)).toBe(start + 2);
  });

  it('accepts a write built on the current revision', async () => {
    const { data, revision } = await store.read();
    expect(await store.write(data, revision)).toBe(revision + 1);
  });

  it('refuses a write built on a stale revision', async () => {
    // Two tabs read the same snapshot.
    const tabA = await store.read();
    const tabB = await store.read();

    // A saves first and wins.
    await store.write(
      { ...tabA.data, projects: tabA.data.projects.map((p) => ({ ...p, name: 'A' })) },
      tabA.revision,
    );

    // B's save is refused instead of erasing A's.
    await expect(store.write(tabB.data, tabB.revision)).rejects.toThrow(StaleRevisionError);
    expect((await store.read()).data.projects[0]!.name).toBe('A');
  });

  it('reports both revisions on the conflict, so the client can resync', async () => {
    const stale = await store.revision();
    await store.write((await store.read()).data);
    try {
      await store.write((await store.read()).data, stale);
      expect.unreachable('expected a StaleRevisionError');
    } catch (e) {
      expect(e).toBeInstanceOf(StaleRevisionError);
      expect((e as StaleRevisionError).expected).toBe(stale);
      expect((e as StaleRevisionError).actual).toBe(stale + 1);
    }
  });

  it('forces the write when no revision is supplied', async () => {
    await store.write((await store.read()).data);
    await expect(store.write((await store.read()).data)).resolves.toBeTypeOf('number');
  });

  it('does not bump the revision when the write is refused', async () => {
    await store.write((await store.read()).data);
    const before = await store.revision();
    await expect(store.write((await store.read()).data, 0)).rejects.toThrow(StaleRevisionError);
    expect(await store.revision()).toBe(before);
  });

  it('serialises two writers that start from the same revision', async () => {
    // What the lock buys over a single-writer store: both writes are issued before
    // either has committed, and exactly one of them lands. Without it both could
    // read the same revision and both write revision+1, and the second would
    // silently erase the first.
    //
    // A WEAKER TEST THAN IT LOOKS, and worth being honest about: PGlite has ONE
    // connection, so these two transactions are queued by the driver and never
    // actually overlap inside Postgres. It pins the API contract; it does not
    // exercise the lock. db/concurrency.test.ts is the one that does, against a
    // real Postgres, and it is the only place a broken lock can turn something
    // red -- note that it has to assert MORE than this test does, because a
    // refusal alone happens with or without the fix.
    const { data, revision } = await store.read();
    const results = await Promise.allSettled([
      store.write({ ...data, meta: { ...data.meta, updatedAt: 'writer-one' } }, revision),
      store.write({ ...data, meta: { ...data.meta, updatedAt: 'writer-two' } }, revision),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(StaleRevisionError);
    expect(await store.revision()).toBe(revision + 1);
  });

  it('never moves the revision backwards, even on an unconditional write', async () => {
    // The symptom a broken revision lock produces. `write` with no expected
    // revision is a FORCED write, not a reset: it must still read the current
    // value and bump it. If the revision ever regresses, every client's If-Match
    // starts matching a revision the store already passed and the 409 mechanism
    // silently stops protecting anything.
    const before = await store.revision();
    expect(await store.write((await store.read()).data)).toBe(before + 1);
    expect(await store.write((await store.read()).data)).toBe(before + 2);
    expect(await store.revision()).toBe(before + 2);
  });
});
