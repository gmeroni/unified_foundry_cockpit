// The boot read's two safety properties: WHICH failures may explain themselves,
// and what happens when a configured database turns out to be empty.
//
// THE FIRST TEST UNDER server/, and vitest.config.ts has been holding the slot
// open for it -- the node project includes `server/**/*.test.ts` with nothing to
// match, on purpose, because a `server/state.test.ts` that silently never ran
// would be the worst possible outcome for a file whose subject is redaction.
//
// WHY NOT src/components/Boot.test.tsx. That file checks how a `remedy` RENDERS.
// It cannot check WHICH failures get one, because that decision is here, and a
// driver message never reaches that component precisely because `bootError`
// below is what stops it. Its "says nothing but the reference" assertion can
// therefore only fail if the component's own static copy gains an `@` or a
// `postgres://` -- worth keeping, and not the safety property. This file holds
// the property; that one holds the rendering.
//
// THE SECOND SUBJECT IS A HOLE THIS BRANCH LEFT OPEN ONE LAYER UP. The seed
// refusal was enforced at `StateStore.open` only, and the store is pinned to
// globalThis for the life of the process -- so a configured database emptied
// AFTER a successful open answered `empty`, and the browser's answer to `empty`
// is to PUT its own bundled seed. `bootSnapshot`'s comment has the full chain.
// The test for it has to reproduce the EMPTIED-AFTER-OPEN state and not merely
// "an empty configured store is refused at open", which db/store.test.ts already
// covers and which passes on the broken code.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootError, bootSnapshot, type BootSnapshot, type BootStoreSurface } from './state.ts';
import { EMPTY_STORE_REMEDY, EmptyStoreError, StateStore } from '../db/store.ts';
import { LockUnavailableError } from '../db/locks.ts';
import { seedState } from '../src/state/seed';

// `bootSnapshot` logs every failure, which is half of the trade it makes. Silence
// it so a passing run is quiet, and keep the spy so the tests can assert the log
// HAPPENED -- the version before this branch logged nothing at all, and a hosted
// boot failure existed only on the screen of whoever hit it.
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  logged.mockRestore();
});

/** A driver error of the shape that actually reaches this code. */
const DRIVER_MESSAGE = 'getaddrinfo ENOTFOUND ep-cool-name-123.eu-central-1.aws.neon.tech';

describe('bootError decides which failures may explain themselves', () => {
  it('gives a driver failure a reference and NOTHING else', () => {
    // The default, and the one that regresses quietly. A well-meaning "just show
    // the error, it helps debugging" edit fails here rather than in a screenshot
    // of a preview deployment.
    const boot = bootError(new Error(DRIVER_MESSAGE), 'REF1');

    expect(boot).toEqual({ status: 'error', reference: 'REF1' });
    expect(boot.status === 'error' && boot.remedy).toBeUndefined();
    expect(JSON.stringify(boot)).not.toContain('neon.tech');
    expect(JSON.stringify(boot)).not.toContain(DRIVER_MESSAGE);
  });

  it('gives the seed refusal the remedy, because it is the one with an action', () => {
    const boot = bootError(new EmptyStoreError(), 'REF2');

    expect(boot).toEqual({ status: 'error', reference: 'REF2', remedy: EMPTY_STORE_REMEDY });
    expect(boot.status === 'error' && boot.remedy).toContain('Neon point-in-time restore');
  });

  it('recognises the refusal through a DUPLICATED module', () => {
    // Next compiles db/store.ts twice, so there are two EmptyStoreError classes
    // and `instanceof` matches one of them. A regression to `instanceof` here
    // shows the deployment that has loaded no data a bare reference number
    // instead of the command that fixes it -- and this is the one boot failure
    // where the person reading the page and the person who can fix it are the
    // same person. Built as a real Error subclass with the same `name`, which is
    // what the other module graph actually throws.
    class ForeignEmptyStoreError extends Error {
      constructor() {
        super(EMPTY_STORE_REMEDY);
        this.name = 'EmptyStoreError';
      }
    }
    const boot = bootError(new ForeignEmptyStoreError(), 'REF3');

    expect(boot).toEqual({ status: 'error', reference: 'REF3', remedy: EMPTY_STORE_REMEDY });
  });

  it('says nothing about an error that merely mentions being empty', () => {
    // The counter-test for the `name` guard. `isEmptyStoreError` is deliberately
    // weaker than the other two guards in db/store.ts because the class has no
    // own fields; what it must not become is a substring match on the message.
    const boot = bootError(new Error(EMPTY_STORE_REMEDY), 'REF4');

    expect(boot).toEqual({ status: 'error', reference: 'REF4' });
  });
});

describe('bootSnapshot when the store cannot be opened', () => {
  it('logs the driver message, answers with a reference, and renders neither', async () => {
    const boot = await bootSnapshot(() => Promise.reject(new Error(DRIVER_MESSAGE)), false);

    expect(boot.status).toBe('error');
    expect(boot).not.toHaveProperty('remedy');
    expect(JSON.stringify(boot)).not.toContain('neon.tech');

    // Both halves of the trade, in one place: the reference is quotable and the
    // log line is keyed by it.
    const reference = boot.status === 'error' ? boot.reference : '';
    expect(reference).toMatch(/^[0-9A-Z]+$/);
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]?.[0])).toContain(reference);

    // AND THE ERROR OBJECT ITSELF, which is what carries the stack. This is the
    // boundary of the quiet line the seed refusal gets below: a failure nobody
    // anticipated is the case the stack exists for, and "log less" must not
    // spread to it. Fails if the suppression is ever applied unconditionally.
    expect(logged.mock.calls[0]?.[1]).toBeInstanceOf(Error);
    expect(String((logged.mock.calls[0]?.[1] as Error).stack)).toContain('Error');
  });

  // THE COUPLING THIS PINS, and why prose was not enough. `bootSnapshot` decides
  // quiet-vs-loud by `failure.remedy === undefined`, which makes "may explain
  // itself to the page" identical to "needs no stack in the log". Those are two
  // properties, and the error that separates them already reaches this catch:
  // the open is inside the try, so `openDb` taking MIGRATION_LOCK puts a
  // `LockUnavailableError` here.
  //
  // It carries the driver's real error on `cause`, and the wire side withholds
  // the SQLSTATE by design -- so on this path the log is the ONLY place that
  // cause exists. It has no remedy today, so it correctly stays loud.
  //
  // WHAT TO DO WHEN THIS TEST FAILS, because the plausible cause is a FEATURE.
  // A boot-page remedy for a contended lock is exactly the sentence this repo
  // likes -- "the database is still migrating, reload in a few seconds", which
  // the wire side already answers with `Retry-After` -- and writing one makes
  // this branch quiet and deletes the diagnostic. The fix then is NOT to delete
  // the assertion below: it is to stop `remedy` carrying two meanings, by having
  // `bootError` return the volume as its own field. `remedy` is not forbidden
  // here; being quiet is. `bootError`'s header warns about this in prose, and
  // prose does not fail a build.
  it('keeps the error object for a contended lock, whose cause has no other home', async () => {
    const driver = new Error('canceling statement due to lock timeout');
    const contended = new LockUnavailableError(3000, 42, driver);
    const boot = await bootSnapshot(() => Promise.reject(contended), false);

    expect(boot.status).toBe('error');
    expect(logged).toHaveBeenCalledOnce();

    // The assertion that matters, and the one to keep: the object reached the
    // log, so the cause is reachable from it.
    const [, second] = logged.mock.calls[0] ?? [];
    expect(second).toBe(contended);
    expect((second as Error).cause).toBe(driver);
  });

  // THE PRECONDITION THE QUIET LINE RESTS ON, asserted because the quiet branch
  // drops `e` entirely. `isEmptyStoreError` matches on `name` alone, and the
  // branch logs the module CONSTANT rather than `e.message` -- deliberately, so
  // that an error arriving from the other module graph cannot write its own text
  // into the log. The cost of that choice is that anything else the error
  // carries goes with it. Today there is nothing: the class takes no constructor
  // arguments. If it ever gains a `cause`, this fails here rather than silently
  // becoming a confident "restore the database" with no record of what
  // happened.
  it('has nothing on the refusal for the quiet line to lose', () => {
    expect(new EmptyStoreError().cause).toBeUndefined();
  });
});

describe('bootSnapshot when a CONFIGURED database is emptied AFTER it opened', () => {
  // THE REPRODUCTION, and the reason it is built this way. `StateStore.open`
  // refuses an empty configured database, and until this branch the `empty`
  // branch was documented as unreachable on a configured store BECAUSE of that
  // refusal. It holds at open() time only: the store is pinned to globalThis for
  // the life of the process, so a Neon branch reset, a point-in-time restore or a
  // TRUNCATE during a Phase 4 data load leaves a store that opened perfectly well
  // and now answers `has() === false`.
  //
  // So the store here is REAL and OPENED SUCCESSFULLY -- seeded, even -- and then
  // emptied underneath itself. A test that opened an empty configured store
  // instead would pass on the broken code, because the refusal it exercises is
  // the one that already worked.
  //
  // Emptied by deleting `meta` (`hasSnapshot` in db/snapshot.ts is
  // `EXISTS (SELECT 1 FROM meta)`). A branch reset removes more, but this is the
  // whole of what the dangerous path reads.
  //
  // On the EMBEDDED store, with the policy passed as an argument rather than read
  // from DATABASE_URL, so the case runs everywhere `npm test` does. What makes a
  // store precious is the policy, and `bootSnapshot` takes it as a parameter for
  // exactly this reason -- `readBootSnapshot` is where it comes from
  // `shouldAutoSeed`, and db/store.test.ts and db/concurrency.test.ts already
  // pin that it comes out right.
  //
  // ONE STORE FOR THE WHOLE DESCRIBE, opened in `beforeAll`, which is both the
  // convention in db/*.test.ts and a hard requirement: an in-memory PGlite is a
  // whole Postgres in WASM, and four of them in one file took a vitest worker to
  // `Fatal process out of memory: Zone` on a machine that runs the rest of the
  // suite fine. Opening once also models production more closely -- the store
  // opens ONCE, against a populated database, and everything after that is the
  // database changing underneath it.
  let store: StateStore;

  beforeAll(async () => {
    store = await StateStore.open({ log: () => {} });
    // It really did open on a populated store. Every emptying below happens to a
    // store that is already serving.
    expect(await store.has()).toBe(true);
  });

  afterAll(async () => {
    await store.close();
  });

  // `meta` is what `has()` is defined by, so removing the row is the whole of the
  // emptied state as far as the boot read can tell -- and it resets the one test
  // below that writes a snapshot back.
  beforeEach(async () => {
    await store.db.query('DELETE FROM meta');
  });

  it('is the state that would have let the browser seed a real database', async () => {
    // The two preconditions, asserted so the mechanism is on the record rather
    // than in a comment. `has() === false` is what produced `empty`;
    // `revision() === 0` is why the resulting `If-Match: 0` MATCHED and the
    // write landed. Either one alone would have been harmless.
    expect(await store.has()).toBe(false);
    expect(await store.revision()).toBe(0);
  });

  it('refuses, and says how the data arrives', async () => {
    const boot = await bootSnapshot(() => Promise.resolve(store), false);

    expect(boot.status).toBe('error');
    expect(boot.status === 'error' && boot.remedy).toBe(EMPTY_STORE_REMEDY);
    // The assertion that fails on the broken code, spelled out because `empty` is
    // the specific wrong answer: `adoptBootSnapshot` answers it by setting
    // `needsInitialSnapshot`, and `createInitialSnapshot` PUTs `seedState()`.
    expect(boot.status).not.toBe('empty');
  });

  it('logs the refusal as ONE line with no stack, and still names the reference', async () => {
    // THE ANTICIPATED FAILURE IS NOT A SURPRISE, and logging it like one had a
    // cost that grows with exactly the deployment it describes. A Server
    // Component renders per request, so a deployment pointed at an empty
    // database ran this catch on every request and emitted a full stack each
    // time -- of an error constructed with no arguments, raised two lines up,
    // whose message is a constant. The genuine failures went underneath it.
    //
    // WHAT MUST SURVIVE is the reference and the cause: this line is how an
    // operator finds out why the deployment will not render, and the phase's
    // whole thesis is that a boot failure is never silent on the server.
    const boot = await bootSnapshot(() => Promise.resolve(store), false);

    expect(boot.status === 'error' && boot.remedy).toBe(EMPTY_STORE_REMEDY);
    expect(logged).toHaveBeenCalledOnce();

    const [line, ...rest] = logged.mock.calls[0] ?? [];
    // The assertion that fails on the old code: passing the Error as a second
    // argument is precisely what printed the stack. There must not be one.
    expect(rest).toEqual([]);
    expect(String(line)).toContain(boot.status === 'error' ? boot.reference : 'no reference');
    expect(String(line)).toContain('Neon point-in-time restore');
    // The line reports a refusal, not an unexplained failure -- and carries no
    // class name, because the reader needs the fix rather than the throw site.
    expect(String(line)).not.toContain('EmptyStoreError');
  });

  it('still answers `empty` on the EMBEDDED store, which is allowed to be seeded', async () => {
    // The counter-test, and the reason the re-check is `shouldAutoSeed` rather
    // than "a store that is empty at read time is broken". An embedded PGlite
    // database with no db/seed.sql is SUPPOSED to let the client write the first
    // snapshot; that is the documented third row of README's boot table and it
    // must not have been collapsed into the refusal.
    const boot = await bootSnapshot(() => Promise.resolve(store), true);

    expect(boot).toEqual({ status: 'empty', revision: 0 });
    expect(logged).not.toHaveBeenCalled();
  });

  it('answers `data` again once the store holds a snapshot, policy or no policy', async () => {
    // The other counter-test: the refusal is about an EMPTY store, not about a
    // store this process may not seed. A production server must boot against a
    // database that HAS data -- that is the entire point of Phase 4 -- so a
    // re-check that refused every configured store would ship a deployment that
    // never renders.
    await store.write(seedState());

    const boot = await bootSnapshot(() => Promise.resolve(store), false);

    expect(boot.status).toBe('data');
    expect(boot.status === 'data' && boot.data.projects.length).toBe(seedState().projects.length);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe('readBootSnapshot wires the store to the SAME policy StateStore.open gets', () => {
  // THE SEAM THAT MAKING `mayAutoSeed` A PARAMETER OPENED, and pinning it is what
  // stops the parameter being a step backwards. Every test above injects a
  // literal, so all of them stay green if the production call site is edited from
  // `shouldAutoSeed({ databaseUrl })` to `true` -- the original hole, reopened,
  // with the whole suite passing. db/store.test.ts makes the same argument one
  // layer down: a pure test of a policy proves nothing about whether the code
  // CONSULTS it.
  //
  // TWO PIECES OF MODULE-SCOPE STATE, so both are reset per case. `databaseUrl`
  // is read once when server/state.ts evaluates, which is why this goes through
  // `vi.resetModules()` and a dynamic import rather than the static one at the
  // top of this file. And the opened store is latched on `globalThis`, which
  // SURVIVES a module reset -- that is the point of the latch, not an accident of
  // it -- so a case that forgot the delete would be handed the previous case's
  // store and prove nothing.
  //
  // The mock replaces `StateStore.open` and NOTHING else: `shouldAutoSeed`,
  // `EmptyStoreError` and `isEmptyStoreError` are spread through from the real
  // module, because they are the code under test.
  const EMPTY: BootStoreSurface = {
    has: () => Promise.resolve(false),
    read: () => Promise.reject(new Error('the refusal must land before read()')),
    revision: () => Promise.resolve(0),
  };

  function forgetLatchedStore(): void {
    delete (globalThis as { __ufrmStateStore?: unknown }).__ufrmStateStore;
  }

  async function bootWith(databaseUrl: string): Promise<BootSnapshot> {
    vi.resetModules();
    forgetLatchedStore();
    // `''` is how this repo spells "not set" -- playwright.config.ts blanks it
    // rather than deleting it, and server/state.ts reads `|| undefined`.
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.doMock('../db/store.ts', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../db/store.ts')>()),
      StateStore: { open: () => Promise.resolve(EMPTY) },
    }));
    const { readBootSnapshot } = await import('./state.ts');
    return readBootSnapshot();
  }

  afterEach(() => {
    vi.doUnmock('../db/store.ts');
    vi.unstubAllEnvs();
    vi.resetModules();
    forgetLatchedStore();
  });

  it('refuses an empty store when DATABASE_URL is set', async () => {
    const boot = await bootWith('postgres://role:pw@db.example.invalid:5432/cockpit');

    expect(boot.status).toBe('error');
    expect(boot.status === 'error' && boot.remedy).toBe(EMPTY_STORE_REMEDY);
    // And says nothing about the URL it was given, which is the other half of
    // what a configured store means here.
    expect(JSON.stringify(boot)).not.toContain('db.example.invalid');
    expect(JSON.stringify(boot)).not.toContain('role');
  });

  it('still hands the browser `empty` when DATABASE_URL is NOT set', async () => {
    const boot = await bootWith('');

    expect(boot).toEqual({ status: 'empty', revision: 0 });
  });
});

describe('the boot read asks the store for nothing it could write with', () => {
  it('is satisfied by has/read/revision alone', () => {
    // A type-level assertion with a runtime body, and the runtime body is the
    // lesser half. `BootStoreSurface` deliberately omits `write`: rendering a
    // page must never be able to modify the store, and the way to KNOW that is a
    // parameter that cannot express it. If someone widens the surface to the
    // whole StateStore, this stops compiling.
    const readOnly: BootStoreSurface = {
      has: () => Promise.resolve(false),
      read: () => Promise.resolve({ data: seedState(), revision: 1 }),
      revision: () => Promise.resolve(1),
    };

    expect(Object.keys(readOnly).sort()).toEqual(['has', 'read', 'revision']);
    expect(readOnly).not.toHaveProperty('write');
  });
});
