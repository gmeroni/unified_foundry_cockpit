'use client';

/**
 * A callback with one identity for the life of the component that always runs the
 * latest closure. Rows are memoised on their props; routing their handlers
 * through this keeps a keystroke in one cell from re-rendering every row.
 */

import { useCallback, useEffect, useRef } from 'react';

export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
