'use client';

// The boundary for everything under the root layout that has no more specific
// one: a throw from app/(cockpit)/layout.tsx itself (the `<GuardedSurface>` role
// check, or anything else above BootGate), from app/no-access/page.tsx or
// app/denied/page.tsx, or from app/not-found.tsx. A throw from any of the six views is caught first by its
// OWN error.tsx (app/(cockpit)/*/error.tsx and app/(cockpit)/error.tsx) and
// never reaches here.
//
// THE ONE BOUNDARY WHOSE reset() DOES REACH StateProvider, and the reason this
// header carries an argument app/route-error.tsx's could not.
//
// Next composes app/(cockpit)/layout.tsx -- BootGate, AppProviders, AppTree,
// StateProvider, AppShell, all of it -- as the CHILD this boundary wraps, the
// same way that layout wraps a view for its own sibling error.tsx. So where the
// six view-level boundaries sit BELOW StateProvider (an ancestor reset()
// cannot touch), this one sits ABOVE it: reset() here clears the boundary and
// re-renders that whole subtree, so StateProvider can be handed a `boot` prop
// it has not seen before.
//
// WHETHER THAT COSTS A SERVER ROUND TRIP IS NOT ASSERTED HERE. An earlier draft
// of this comment said reset() "re-reads the store -- a fresh server round
// trip". Half of that is checkable and half is not. Checkable: readBootSnapshot
// is wrapped in `cache()` (server/state.ts) whose own docstring says React
// de-duplicates "for the lifetime of one request and no longer", and this route
// group is `force-dynamic`, so a SECOND request certainly re-reads. Not
// checkable from this repo: whether reset() issues that second request at all,
// or merely re-renders the client boundary over the payload it already has.
// That is Next 16 runtime behaviour with no test here pinning it. Nothing below
// depends on the answer, so the claim is dropped rather than guessed.
//
// WHAT THE STORE DOES, in the two cases this boundary actually has:
//
//   * THE APP HAD BOOTED. src/state/StateProvider.tsx's `adopted` latch is a
//     module-scope `let`, not a ref or state, and a module is not torn down by
//     a component remounting -- `let adopted = false` is evaluated once, at the
//     client's first import. So `adoptOnce` returns before it looks at the new
//     `boot` prop, `adoptBootSnapshot` is not called a second time, and
//     `replaceAll` never runs. The Zustand store (src/state/store.ts, also
//     module scope) is not written to by this remount: unsaved edits are
//     exactly where they were. This is the branch StateProvider's own comment
//     names, "an error boundary remounting the tree".
//   * THE APP HAD NOT BOOTED -- a throw from this layout's own body (the
//     `<GuardedSurface>` role check), from a refusal page, or from
//     app/not-found.tsx, all of which are listed at the top of this file. Here `adopted` is still
//     `false`, AppTree's chunk may never have loaded, and a later successful
//     render WILL adopt for the first time. No edit is lost because there were
//     no edits: the store never held anything but its placeholder seed.
//
// So the conclusion holds in both cases, but for two different reasons, and the
// first reason does not cover the second. The previous version of this comment
// asserted "by the time this boundary's fallback can exist, the app already
// booted once" as though it covered everything, which contradicted this file's
// own opening paragraph.
//
// TWO THINGS "THE STORE IS UNTOUCHED" DOES NOT COVER, named rather than left
// as a happy silence, because a claim this specific sets the standard it is
// then held to:
//
//   * THE REVISION. `adoptBootSnapshot` begins `revision = boot.revision`, so
//     the early return keeps the OLD revision. If another writer committed
//     while this fallback was on screen, the next autosave PUTs a stale
//     `If-Match`, takes the 409 path, and adopts the server's snapshot. That is
//     the documented conflict policy and not something this boundary
//     introduced -- a stale revision has always meant "server wins, user is
//     told" -- but it is a statement about revision bookkeeping, not the store.
//   * THE PENDING WRITE. This boundary does unmount StateProvider, so
//     src/state/persistence.ts's autosave teardown runs, and that teardown
//     CLEARS `debounceTimer` rather than flushing it. Autosave debounces at
//     500 ms and that same callback writes both localStorage and the server
//     PUT, so an edit made in the half-second before the throw is in the store
//     and persisted nowhere -- and it is not re-queued, because the fresh
//     subscription on remount only fires on FUTURE changes. It survives in the
//     tab until the next edit and is lost on the next full document load, which
//     is exactly what this panel's own "Reload the app" does. Flushing instead
//     of dropping is a change to src/state/persistence.ts, outside this phase's
//     ownership; it is written down here so the next person to own that file
//     finds it. This is also part of why this boundary passes
//     `assureDataIsSafe={false}`: the reassuring copy would be a promise about
//     durability that this path cannot keep.
//
// The remounted effect's `initAutosave()` and `createInitialSnapshot()`
// (src/state/persistence.ts) re-arm the same way they would after any genuine
// unmount/remount -- both are guarded by their OWN module-scope latches
// (`unsubscribe`, `needsInitialSnapshot`), so neither double-subscribes to the
// store nor re-seeds one that already holds real data. Verified by reading
// both guards, not assumed: `initAutosave` returns its existing teardown early
// if `unsubscribe` is already set, and only sets it after the previous
// teardown ran; `createInitialSnapshot` no-ops unless `needsInitialSnapshot`
// was set, which only happens when the ORIGINAL boot found the store reachable
// and empty -- a fact about the database, not about this remount.

// WHY "TRY AGAIN" REFRESHES AS WELL AS RESETS, on this boundary only. Every
// throw this boundary catches came off a SERVER render -- the layout's own
// body, app/no-access/page.tsx, app/not-found.tsx, all of which are Server
// Components (app/providers.tsx's `ssr: false` is what keeps the six views out
// of that list, and they have their own boundaries anyway). `reset()` clears
// the boundary and re-renders its children; whether that also re-requests the
// server payload is the Next 16 behaviour this file declines to assert above.
// `router.refresh()` does not need asserting -- re-requesting the current route
// from the server is the whole of what it does. Calling both means the button
// works whichever way reset() behaves, instead of resting on the answer.
//
// One `startTransition` around the pair so the refresh and the boundary clear
// land as a single update, rather than clearing to a subtree that is still
// waiting for its payload.
//
// The six per-route boundaries deliberately do NOT do this: their errors are
// client render throws, reset() genuinely re-renders the failing component, and
// a refresh there would discard the RSC payload for a tree that never failed.

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RouteError } from './route-error';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const retry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };
  return (
    <RouteError
      error={error}
      reset={retry}
      // "This page" AND NOT "The cockpit", which is what it said until a
      // review noticed that the largest piece of text on the panel was still
      // making the claim the body copy below had just stopped making. Two of
      // this boundary's three subjects are app/no-access/page.tsx and
      // app/not-found.tsx; telling someone who cannot sign in that the
      // cockpit -- a surface they have never reached -- hit a bug is the same
      // over-reach in a bigger font.
      heading="This page"
      fullPage
      // `false`, and this was a real correction rather than tidying. The
      // reassurance RouteError shows by default says autosave is still running
      // underneath the failure -- true for the six per-route boundaries, which
      // sit below StateProvider in a booted app. This boundary also catches
      // app/no-access/page.tsx and a throw from the cockpit layout's own body,
      // where nothing has booted: no store, no StateProvider, `adopted` still
      // false, initAutosave never called. Promising a login page's reader that
      // their edits are being saved is precisely the unbacked claim this phase
      // is here to delete.
      assureDataIsSafe={false}
    />
  );
}
