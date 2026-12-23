// The Timelines event bus: how a store tells a view something worth a toast
// happened (a conflict, a cascade, a rejected edit) without importing the view.
//
// A BUS, NOT STORE STATE. An event is a moment, not a condition: kept in state it
// would need clearing and would re-fire on every re-render. Handlers are called
// synchronously in subscription order; a handler that throws is isolated so one
// broken toast cannot stop the store's own work.
//
// ONE SHARED DEFAULT BUS. Boards and the workspace emit to it, and
// useTimelinesEvents subscribes to it, so a toast host mounted once in the layout
// hears every store in the tab. Tests build their own with createEventBus().

import { useEffect, useRef } from 'react';
import type { TimelinesEvent } from './types';

export type TimelinesEventHandler = (event: TimelinesEvent) => void;

export interface TimelinesEventBus {
  emit(event: TimelinesEvent): void;
  subscribe(handler: TimelinesEventHandler): () => void;
}

export function createEventBus(): TimelinesEventBus {
  const handlers = new Set<TimelinesEventHandler>();
  return {
    emit(event) {
      for (const h of [...handlers]) {
        try {
          h(event);
        } catch {
          // A toast that throws must not break the save path.
        }
      }
    },
    subscribe(handler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
  };
}

export const timelinesEvents: TimelinesEventBus = createEventBus();

/**
 * Subscribe a component to every TimelinesEvent. The handler may change every
 * render; the subscription is made once and always calls the latest one.
 */
export function useTimelinesEvents(
  handler: TimelinesEventHandler,
  bus: TimelinesEventBus = timelinesEvents,
): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => bus.subscribe((e) => latest.current(e)), [bus]);
}
