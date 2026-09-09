// The one StateStore this server process owns, plus the boot snapshot the root
// layout renders with. Server-only: nothing here may be imported from a
// component that ships to the browser.
//
// This is what vite-plugin-state.ts used to be. The plugin held a store per Vite
// process and mounted db/api.ts on `configureServer`; Vercel runs neither, so the
// same two jobs move here -- one process-wide store, and one place that decides
// WHICH database it opens.
//
// WHICH DATABASE, in one rule: `DATABASE_URL` if it is set, otherwise an embedded
// PGlite database.
//
//   * DATABASE_URL set -- a Neon branch (or any Postgres). The deployed
//     configuration, reachable locally by exporting one variable.
//   * unset -- PGlite, Postgres compiled to WASM inside this process. Identical
//     SQL, no service, no account, no network. `COCKPIT_PGDATA` gives it a
//     directory so the data survives a restart; without one it is in memory and
//     every `npm run dev` starts from db/seed.sql.
//
// THE SAME VARIABLE ALSO DECIDES WHETHER AN EMPTY STORE MAY BE SEEDED, and one
// rule doing both jobs is deliberate rather than economical. `shouldAutoSeed` in
// db/store.ts refuses to fill an empty CONFIGURED database from db/seed.sql --
// the demo dataset is for the embedded store only -- and its header argues why
// that discriminator beats `VERCEL_ENV`. Nothing here passes `autoSeed`: this
// module is the production caller, and the production answer is the default.
// That is the whole audit, and it fits on this line.
//
// AND THE RULE IS ASKED TWICE, which is not belt-and-braces. `StateStore.open`
// applies it once, when the process starts; `readBootSnapshot` applies it again
// on every read, because the store outlives the answer. A configured database
// that is emptied AFTER a successful open would otherwise hand the browser an
// `empty` verdict, and the browser's answer to `empty` is to write its own seed.
// `bootSnapshot` below has the full chain.
//
// The e2e suite (playwright.config.ts) BLANKS both variables, so its server gets
// an in-memory database that lives and dies with the run -- committed seed data,
// no client names in a CI log, and nothing a developer's exported DATABASE_URL
// can redirect at production.
//
// ONE STORE, PINNED TO globalThis. An in-memory PGlite database IS its module
// instance: two copies of this module are two different databases, and the route
// handler and the layout would then disagree about what is stored. Next's dev
// server re-evaluates modules on every hot update, so a plain module-scope
// `let` is not a singleton there -- the global is.

import path from 'node:path';
import { cache } from 'react';
import { failureReference } from '../db/reference.ts';
import {
  EMPTY_STORE_REMEDY,
  EmptyStoreError,
  isEmptyStoreError,
  shouldAutoSeed,
  StateStore,
} from '../db/store.ts';
import type { AppState } from '../src/domain/types.ts';

/** `''` means "not set": playwright.config.ts blanks these rather than deleting them. */
const databaseUrl = process.env.DATABASE_URL || undefined;
const dataDirName = process.env.COCKPIT_PGDATA || undefined;

/**
 * MAY A CLIENT FILL THIS STORE IF IT IS EMPTY? One constant, read by both
 * surfaces.
 *
 * `readBootSnapshot` passes it to `bootSnapshot`, and app/api/state/route.ts
 * passes it to `handleStateRequest`. Both used to derive their own answer -- and
 * until Phase 3 `/api/state` did not ask the question at all, which is what let
 * an empty configured database answer GET 204 to a warm process and 503 to a
 * cold one (db/api.ts's `refuseEmptyStore` has that chain). Deriving it twice
 * would make agreement a convention; one exported constant makes it the only
 * possible outcome.
 *
 * A module-scope constant rather than a function because `databaseUrl` above
 * already is one: the process opens exactly one store, against exactly one
 * database, and the policy is a property of that database.
 */
export const mayAutoSeed = shouldAutoSeed({ databaseUrl });

interface StoreHolder {
  __ufrmStateStore?: Promise<StateStore>;
}

const holder = globalThis as unknown as StoreHolder;

/**
 * The process-wide store, opened (and migrated, and seeded) at most once.
 *
 * A rejected promise is dropped rather than cached: a database that was down
 * when the first request arrived must not stay "down" for the life of the
 * process.
 */
export function stateStore(): Promise<StateStore> {
  holder.__ufrmStateStore ??= StateStore.open({
    databaseUrl,
    // path.resolve leaves an absolute COCKPIT_PGDATA alone, so the override takes
    // either a path relative to the project root or an absolute one (a temp dir).
    //
    // turbopackIgnore, and not optional: static analysis cannot see where this
    // path goes, so it concludes the whole project has to be traced into the
    // server output — and this repo's untraceable folder is `data/`, which holds
    // real client projects and real people's names. The directory is opened at
    // RUNTIME and is never a build input, so there is nothing here to trace.
    dataDir:
      dataDirName === undefined
        ? undefined
        : path.resolve(/*turbopackIgnore: true*/ process.cwd(), dataDirName),
  }).catch((e: unknown) => {
    holder.__ufrmStateStore = undefined;
    throw e;
  });
  return holder.__ufrmStateStore;
}

/**
 * What the root layout needs to render: the snapshot, or a reason it has none.
 *
 * Three outcomes, and the third is the point of this whole phase:
 *   * `data`  -- the store holds a snapshot. It is rendered directly; the browser
 *                makes no /api/state request at boot at all.
 *   * `empty` -- the store is reachable and holds nothing (db/seed.sql absent).
 *                The client seeds it from its own bundled seed on first write,
 *                exactly as it always has. REACHABLE ONLY ON THE EMBEDDED
 *                STORE, and that is enforced HERE, at read time, not inherited
 *                from `StateStore.open`'s refusal. Letting the browser's own
 *                bundled seed populate a real Postgres is the same act the seed
 *                refusal exists to stop, one layer up -- so this branch checks
 *                the same policy again rather than assuming open() already did.
 *                `readBootSnapshot` below argues why assuming was wrong.
 *   * `error` -- the store could not be read, OR it is a configured database
 *                that is empty. The app does NOT render. Before this, a failed
 *                boot fetch silently switched the tab to per-browser
 *                localStorage and said nothing, so two people on a shared
 *                deployment could edit divergent copies for an afternoon.
 */
export type BootSnapshot =
  | { status: 'data'; data: AppState; revision: number }
  | { status: 'empty'; revision: number }
  /**
   * `remedy` is set only when the failure is one this repo AUTHORED a sentence
   * for -- today that is exactly one, `EMPTY_STORE_REMEDY`. It is rendered into
   * the page; a driver's message never is. See the catch below.
   */
  | { status: 'error'; reference: string; remedy?: string };

/**
 * WHICH FAILURES MAY SAY WHY, as a pure function, because that decision is the
 * safety property and a safety property that cannot be asserted is a comment.
 *
 * The default is a reference and nothing else. A driver's failure message names
 * the thing it failed to reach -- a Neon endpoint hostname, a role, a local path
 * -- and this value is rendered into a page body, which is what ends up in a
 * pasted screenshot. Phase 3 puts auth in front of the deployment; preview
 * deployments happen before Phase 3.
 *
 * ONE EXCEPTION, and the reason it is not a hole in the rule: EMPTY_STORE_REMEDY
 * is a constant in db/store.ts that interpolates nothing. It cannot name a host,
 * a role, a password or a path, because it does not have access to any --
 * EmptyStoreError is constructed with no arguments. The rule is "do not render
 * what the DRIVER wrote"; a sentence this repo wrote, saying which npm script
 * loads the data, is not that.
 *
 * It is also the only boot failure with an action a reader can take. A reference
 * alone would be actively unhelpful here: the server log would say "the database
 * is empty" and the page would say "quote this number", and both readers are
 * usually the same person.
 *
 * EXPORTED FOR server/state.test.ts, which is the only thing that can hold the
 * rule still. src/components/Boot.test.tsx checks that a `remedy` renders and
 * that the static copy carries no connection target, and that is all it can
 * check -- a driver message never reaches it, because this function is what
 * decides it never does. Pinning "which" here and "how it renders" there is the
 * split that makes both tests able to fail.
 *
 * NO LOGGING HERE, on purpose: pure means a test can call it a hundred times
 * without a console to silence, and the caller is where the error and its
 * reference are still both in scope.
 *
 * ITS VERDICT ALSO SETS HOW LOUDLY THE CALLER LOGS, which is the one thing to
 * know before adding a second `remedy`. `bootSnapshot`'s catch logs a stack for
 * a failure with no remedy and a single line for one that has it, on the
 * reasoning that authoring a sentence for a failure IS anticipating it. That
 * makes the two properties one decision instead of two that must agree -- the
 * point -- but it also means a `remedy` added to a failure whose message nobody
 * has read would suppress the stack that would have explained it. A new remedy
 * is a claim that the case is understood; add one only when it is.
 */
export function bootError(
  e: unknown,
  reference: string,
): Extract<BootSnapshot, { status: 'error' }> {
  if (isEmptyStoreError(e)) return { status: 'error', reference, remedy: EMPTY_STORE_REMEDY };
  return { status: 'error', reference };
}

/**
 * Exactly what the boot read asks a store for -- three methods, none of which
 * writes.
 *
 * Read-only BY TYPE rather than by convention. Rendering a page must never be
 * able to modify the store, and the way to know that is a parameter that cannot
 * express it: `write` is absent, so the seed-refusal reasoning below cannot be
 * undone by a later edit that "just" persists something during boot.
 *
 * NOT `StateStoreSurface` from db/api.ts, which is the same Pick PLUS `write`.
 * The one method they differ by is the whole point of this one, so sharing a
 * type between them would erase the only thing it says. Both exist for the same
 * reason -- a caller takes what it calls, so a test can stand in a stub that the
 * compiler checks -- and neither is a copy of the other.
 */
export type BootStoreSurface = Pick<StateStore, 'has' | 'read' | 'revision'>;

/**
 * The boot read, against a store this function opens itself.
 *
 * A PROVIDER AND NOT A STORE, and the reason is testability, not a bug: unlike
 * app/api/state/route.ts, this path never had the open outside its catch. What
 * it did not have was a way in. `readBootSnapshot` fixes its store AND its
 * policy at module scope, so the case that matters most -- an open that SUCCEEDS
 * against a database that is empty -- was unreachable from a test without a real
 * Postgres. Injecting both makes it reachable in `npm test`.
 *
 * It keeps the open inside the try as a side effect, which is worth keeping
 * deliberately rather than by luck: an unreachable host, a bad connection option
 * or a contended MIGRATION_LOCK has to land in the catch below, or the layout
 * renders whatever Next does with an unhandled rejection.
 */
export async function bootSnapshot(
  openStore: () => Promise<BootStoreSurface>,
  mayAutoSeed: boolean,
): Promise<BootSnapshot> {
  try {
    const store = await openStore();
    if (!(await store.has())) {
      // THE SEED REFUSAL, RE-CHECKED AT READ TIME. `StateStore.open` refuses an
      // empty configured database, and until this line that was taken as
      // sufficient -- the `empty` branch's own comment said an empty configured
      // store "does not get this far". It holds at open() TIME only. The store is
      // pinned to globalThis for the life of the process, so a database emptied
      // AFTER a successful open -- a Neon branch reset, a point-in-time restore,
      // a TRUNCATE during a Phase 4 data load -- is a store that opened fine and
      // now answers `has() === false`.
      //
      // What `empty` then sets in motion, in full, because no single step of it
      // looks wrong: `adoptBootSnapshot` sets `needsInitialSnapshot`
      // (src/state/persistence.ts) -> `StateProvider` calls
      // `createInitialSnapshot()` -> `saveToServer(useStore.getState().data)`,
      // whose value is `seedState()` (src/state/store.ts) because no snapshot
      // ever arrived to replace it. `readRevision` answers 0 on an empty `meta`,
      // so the `If-Match: 0` that write carries MATCHES and the write lands. Net
      // effect: the eight-project DEMO dataset in the real database, arriving
      // through the browser instead of through `bootstrap` -- exactly the act the
      // seed refusal exists to stop, one layer further up than it was looking.
      //
      // AND THIS IS THE ONLY PLACE THAT NEEDS THE CHECK, which is worth stating
      // because `GET /api/state` also answers "empty" (204) and looks like the
      // same hole. It is not: `adoptServerState` in src/state/persistence.ts
      // returns early on any answer that is not `data`, so a 204 makes the tab
      // keep its own snapshot and write nothing. `needsInitialSnapshot` -- the
      // one flag that turns "empty" into a PUT -- is set from the BOOT verdict
      // and from nowhere else.
      //
      // Raised as an EmptyStoreError rather than answered here so there is
      // exactly ONE place in this module that decides what a failure may say.
      // The alternative -- mint a reference, log, and return the remedy inline --
      // duplicates all three next to the catch that already does them correctly,
      // and duplicated redaction policy is how the next hole gets opened. The
      // condition IS the one open() names, so it gets that error's name.
      if (!mayAutoSeed) throw new EmptyStoreError();
      return { status: 'empty', revision: await store.revision() };
    }
    const { data, revision } = await store.read();
    return { status: 'data', data, revision };
  } catch (e) {
    // The message goes to the SERVER log and a reference goes to the page.
    //
    // The previous version logged NOTHING, so a hosted boot failure existed only
    // on the screen of whoever hit it: the phase whose whole thesis is "fail
    // loudly" was failing silently on the server. `bootError` above owns the
    // other half -- what the page is allowed to say.
    //
    // AT THE VOLUME THE CLASSIFICATION EARNS. An UNEXPECTED failure is worth a
    // stack: nobody has read its message, and the stack is the only thing that
    // says where it came from. The seed refusal is the opposite. On this path it
    // has exactly two origins -- the `throw` in the `has()` branch above, and
    // `StateStore.open` (db/store.ts) inside `openStore()` -- both of which mean
    // the one thing, and `EmptyStoreError` is constructed with no arguments, so
    // its stack points at code a reader already has open. Logging it in full
    // meant a deployment pointed at an empty database emitted a stack on every
    // boot read, which on a Server Component is every request, and the genuine
    // failures went underneath it.
    //
    // ASKED OF `failure.remedy`, NOT OF `isEmptyStoreError(e)` AGAIN, and that is
    // the part worth being careful about rather than the suppression itself.
    // `bootError` is this module's one classifier; a second predicate here would
    // be a second place deciding what a failure IS, and the two would have to
    // stay in step by convention. This branch's own history has a Critical from
    // exactly that shape. `remedy` is set for precisely the failures this repo
    // authored a sentence for -- which is the same set as "anticipated", because
    // authoring the sentence is what anticipating it consists of -- so reading
    // the verdict costs nothing and cannot drift from it.
    //
    // The quiet line still carries the reference, so "fail loudly" survives; a
    // reader gets the cause and the fix without the stack. Logging `remedy` is
    // safe for the same reason RENDERING it is: a constant that interpolates
    // nothing, which is the argument `bootError` above makes in full.
    const reference = failureReference();
    const failure = bootError(e, reference);
    if (failure.remedy === undefined) {
      console.error(`[state] boot read failed (ref ${reference})`, e);
    } else {
      console.error(`[state] boot read refused (ref ${reference}): ${failure.remedy}`);
    }
    return failure;
  }
}

/**
 * What the root layout actually calls.
 *
 * `cache()` so this is once per request BY CONSTRUCTION rather than by
 * measurement. A snapshot is fourteen SELECTs and ~124 KB of JSON; the layout
 * looks like it renders once, and mostly does, but "mostly" is not a property to
 * rest a per-request database read on. React de-duplicates the call for the
 * lifetime of one request and no longer.
 *
 * The two arguments are this module's whole configuration: the process-wide
 * store, and the same `shouldAutoSeed` rule `StateStore.open` was given. Passing
 * the rule rather than re-deriving it is what makes "the boot page and the store
 * agree about which databases are precious" true by construction -- and it is
 * now literally one constant, `mayAutoSeed` above, which /api/state reads too.
 */
export const readBootSnapshot = cache(
  (): Promise<BootSnapshot> => bootSnapshot(stateStore, mayAutoSeed),
);
