'use client';

// The window's inner width as an external-store read: the server snapshot is a
// desktop default so hydration matches, then the real width takes over. A resize
// listener (not a scroll one) keeps it current.

import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

export function useViewportWidth(): number {
  return useSyncExternalStore(
    subscribe,
    () => window.innerWidth,
    () => 1440,
  );
}
