'use client';

// Put the server's snapshot into the store, then arm autosave.
//
// This is what src/main.tsx's `await boot()` was, minus the await. The snapshot
// already travelled with the document (app/boot-gate.tsx read it server-side),
// so there is nothing to fetch and nothing to wait for — the first render the
// views ever perform is the real data, not a seed frame that gets replaced.

import { useEffect, type ReactNode } from 'react';
import { adoptBootSnapshot, createInitialSnapshot, initAutosave } from './persistence';
import { inScenarioDocument } from './scenarioMode';
import type { LoadedSnapshot } from './persistence';

export type { LoadedSnapshot } from './persistence';

// Latched at module scope, not in a ref: the store this writes into is module
// scope too, so "has it been adopted" is a fact about the module, not about one
// component instance. React 19 renders every component twice in development, and
// a second replaceAll would both throw away edits made between the two and
// notify subscribers during a render, which React warns about.
//
// A NEWER SNAPSHOT ARRIVING HERE IS DROPPED, on purpose. Client navigation does
// not re-run boot-gate.tsx — the App Router refetches the page segment and keeps
// the layout, measured: the RSC payload for a soft navigation carries no
// snapshot — so today the latch only ever sees one. If something ever does
// re-render it with a fresher one (a `router.refresh()`, an error boundary
// remounting the tree), ignoring it is the right answer anyway: this tab may
// have unsaved edits, and persistence.ts already owns catching up on remote
// writes through the BroadcastChannel and the focus revalidation.
let adopted = false;

function adoptOnce(boot: LoadedSnapshot): void {
  if (adopted) return;
  adopted = true;
  adoptBootSnapshot(boot);
}

export function StateProvider({ boot, children }: { boot: LoadedSnapshot; children: ReactNode }) {
  // During render, before any child has subscribed to the store. An effect would
  // be too late: children would render the seed once and then re-render, and
  // every view derives from `data` through a useMemo that would run twice for it.
  //
  // A SOFT NAVIGATION FROM A SCENARIO DOCUMENT LANDS HERE with the store still
  // holding the scenario. Booting the live plan into it would make this tab a
  // live document whose store came from a scenario, so it reloads instead: the
  // live page gets a fresh document (src/state/scenarioMode.ts). Persistence
  // refuses the adoption and the autosave too; nothing renders meanwhile, so no
  // live view ever shows a scenario's figures.
  const scenario = inScenarioDocument();
  if (!scenario) adoptOnce(boot);

  useEffect(() => {
    if (scenario) {
      window.location.reload();
      return;
    }
    const stop = initAutosave();
    // No-ops unless the server reported an empty store. Deliberately not awaited:
    // it is a write, and nothing renders differently once it lands.
    void createInitialSnapshot();
    return stop;
  }, [scenario]);

  return scenario ? null : <>{children}</>;
}
