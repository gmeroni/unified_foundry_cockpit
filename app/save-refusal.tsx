'use client';

// THE 403, MADE INTO SOMETHING THAT STAYS ON SCREEN.
//
// WHAT A VIEWER SEES TODAY WITHOUT THIS. They type into a cell. The cell takes
// it, because every cell in this app takes it. Autosave debounces 500 ms,
// `PUT /api/state` answers 403, and the report of that is:
//
//   * a toast, which fades after 3.5 seconds (src/components/PersistenceStatus.tsx);
//   * the two words "Not allowed" in the nav (src/components/SaveStatus.tsx),
//     whose explanation is a `title` and a screen-reader-only span.
//
// So the durable, visible record of "your edit was refused" is two words in a
// 56px strip, next to an edit that is still sitting on the screen looking
// saved. design/mockups/07-states-stripi.html block 03 puts this state in a
// CRITICAL BANNER that stays until the condition clears, and block 05's whole
// argument is that this should have been a MODE the reader was told about on
// arrival rather than a refusal they discover by being refused.
//
// -------------------------------------------------------------------------
// THIS IS HALF OF THAT, AND THE HALF IT IS NOT IS WORTH NAMING
// -------------------------------------------------------------------------
//
// The mockup's read-only state has no editable cells at all: "the cells are
// values, not fields, so there is nothing to type into and nothing to lose. A
// greyed-out grid of two hundred disabled inputs is a different, worse
// answer: it says 'you may edit this later', which is false."
//
// Reaching that needs a `canEdit` boolean threaded from
// app/(cockpit)/layout.tsx (which already computes `permits(access, 'editor')`
// one line away from the `isAdmin` it does thread) through app/providers.tsx,
// app/app-tree.tsx and src/components/AppShell.tsx, and then READ by every
// grid and every cell -- src/components/cells/, src/features/team/roster,
// src/features/demand, src/features/data. That is six other agents' files in one
// change, so it is not in this one.
//
// What this does instead is make the refusal persistent, legible and in the
// page rather than in the chrome. It is strictly an improvement on two words
// and a fading toast, and it is strictly less than the mode. Both halves are
// true and the second one is why this file says so out loud.
//
// -------------------------------------------------------------------------
// WHY IT IS NOT A SECOND SOURCE OF TRUTH
// -------------------------------------------------------------------------
//
// It renders nothing until `PUT /api/state` has actually answered 403. There
// is no role prop, no client-side guess at what this account may do, and no
// pre-emptive hiding of controls. THE ENDPOINT REMAINS THE AUTHORITY -- it
// answers 403 to a viewer whether or not anything here renders, and this
// component cannot make a write succeed or fail. It reports; it does not
// decide.
//
// THE SECOND KIND, A WRITE OUTSIDE THE PERSON'S PAGES, is reported the same
// way: by an event (`write-refused`), from the store's own check or from the
// endpoint's 403. The store's check is src/state/writeScope.ts, and it is not a
// second source of truth either -- it runs the endpoint's function
// (src/state/pageOwnership.ts) so the two cannot disagree, and it exists so a
// refused change never sits in the store poisoning every later save.
//
// It also matches on `NOT_PERMITTED_MESSAGE` by identity, not by sniffing a
// status code it cannot see: src/state/persistence.ts is the only thing that
// knows whether a refusal was a 401 or a 403, and it has already made that
// distinction into two different exported constants. Comparing against the
// constant means a change to the sentence cannot silently stop this matching,
// the way a substring test on "not allowed" would.
//
// -------------------------------------------------------------------------
// NO ACTION, AND THAT IS THE ONE DELIBERATE ABSENCE
// -------------------------------------------------------------------------
//
// Every other banner in the catalogue carries a trailing control. This one
// must not: "Not allowed is the only one with no action -- offering a button
// that cannot work is worse than offering nothing." There is no sign-in link
// (they are signed in), no retry (it will refuse again), and no dismiss (the
// condition has not stopped being true because the reader looked at it).
//
// IT CLEARS ON A SUCCESSFUL SAVE AND NOTHING ELSE. If an administrator grants
// the editor role while this tab is open, the next save succeeds and the
// banner goes. Nothing polls.

import { useEffect, useState } from 'react';
import { Banner } from '@/components/ui';
import { onPersistenceEvent, NOT_PERMITTED_MESSAGE } from '@/state/persistence';

export function SaveRefusal() {
  // `account`: the account may save nothing (persistence.ts's one sentence).
  // `scope`: it may save, but not this change; the sentence names the page
  // (src/state/pageOwnership.ts). The edit is already gone in that case, so
  // the banner is a caution rather than critical.
  const [refused, setRefused] = useState<{ kind: 'account' | 'scope'; message: string } | null>(
    null,
  );

  useEffect(
    () =>
      onPersistenceEvent((event) => {
        if (event.kind === 'save-failed' && event.message === NOT_PERMITTED_MESSAGE) {
          setRefused({ kind: 'account', message: NOT_PERMITTED_MESSAGE });
          return;
        }
        if (event.kind === 'write-refused') {
          setRefused({ kind: 'scope', message: event.message });
          return;
        }
        // A save that got through means the account may write after all, so
        // the condition this reports has stopped being true. `save-recovered`
        // and a `saved` outcome are the only two events that prove it; a
        // conflict, an offline and a 500 all leave the question open and so
        // leave the banner where it is.
        if (
          event.kind === 'save-recovered' ||
          (event.kind === 'save-settled' && event.outcome === 'saved')
        ) {
          setRefused(null);
        }
      }),
    [],
  );

  if (refused === null) return null;

  if (refused.kind === 'scope') {
    return (
      <Banner
        className="state-refusal"
        type="caution"
        title="That change needs edit access"
        detail={refused.message}
      />
    );
  }

  return (
    <Banner
      className="state-refusal"
      type="critical"
      title="Not allowed — your last edit was not saved"
      // THE SENTENCE IS persistence.ts's OWN, not a second wording of it. That
      // module writes the user-facing copy for this refusal once
      // (NOT_PERMITTED_MESSAGE) precisely so the nav indicator, the toast and
      // this cannot drift into three accounts of one event -- and the "do not
      // reload, that would discard it" clause is the part a reader most needs
      // and the part a rewrite would most likely lose.
      detail={NOT_PERMITTED_MESSAGE}
    />
  );
}

export default SaveRefusal;
