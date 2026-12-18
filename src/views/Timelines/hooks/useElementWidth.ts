'use client';

// An element's content width through ResizeObserver, for the two decisions the
// toolbar must make in code rather than CSS (the View menu below 1500, the
// search icon below 1100): rendering both variants and hiding one with a
// container query would leave two copies of every control in the accessibility
// tree of any engine that keeps hidden names, and in tests.
//
// A CALLBACK REF, NOT AN EFFECT. The observer starts when React attaches the
// element and stops when it detaches; the width state is set from the observer's
// callback, never synchronously. `fallback` is what renders until the first
// measurement (and where ResizeObserver does not exist: jsdom).

import { useCallback, useRef, useState } from 'react';

export function useElementWidth<T extends HTMLElement>(
  fallback: number,
): [(el: T | null) => void, number] {
  const [width, setWidth] = useState(fallback);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) setWidth(Math.round(w));
    });
    ro.observe(el);
    observer.current = ro;
  }, []);
  return [ref, width];
}
