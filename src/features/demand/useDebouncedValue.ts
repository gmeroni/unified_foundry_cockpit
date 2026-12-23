// Follow a fast-changing value slowly.

import { useEffect, useState } from 'react';

/**
 * `value`, but only after it has stopped changing for `delayMs`.
 *
 * WHAT THIS IS FOR, and it is not performance. The Demand page's search box
 * feeds the same `visibleProjects` memo the filter dropdown does, and that array
 * scopes the Estimate/Actual/Variance band and the demand rollup as well as the
 * card list. Driving those off every keystroke makes the quarter's money a
 * typing artifact -- €618,480, €40,000, €618,480 as you type and backspace --
 * and fires a live-region announcement per character, which is precisely what
 * features/demand/announcement.test.tsx exists to forbid.
 *
 * The state update lives in a TIMER CALLBACK, not in the effect body: the effect
 * only schedules. That is also why it does not trip `set-state-in-effect`, which
 * is at error here -- the rule is about state written during the effect's own
 * synchronous run, and this deliberately is not that.
 *
 * Returns `value` unchanged when `delayMs` is 0, so a test can opt out of timers
 * entirely rather than reaching for fake ones.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    // Nothing to schedule when there is no delay: the return below hands back
    // `value` itself in that case, so writing it to state here would be a
    // synchronous setState in an effect for a value nobody reads.
    if (delayMs <= 0) return;
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return delayMs <= 0 ? value : settled;
}
