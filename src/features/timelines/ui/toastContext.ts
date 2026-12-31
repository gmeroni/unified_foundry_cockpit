// How a Timelines view puts a toast on the page's one region. The region (TlToasts)
// provides it; the Board frame uses it for the toasts that are not store events
// (copied, duplicated, shifted, baseline saved, link created).

import { createContext, useContext } from 'react';
import type { ToastSpec } from './toastModel';

export interface TlToastApi {
  push(spec: ToastSpec): void;
  /** The board registers what "Retry now" does while it is open; null clears it. */
  setRetry(fn: (() => void) | null): void;
  /**
   * Hold the region while a modal is open (design.md §6.1): toasts keep queuing
   * but none shows, and none times out, until the hold is released. A toast
   * behind a modal is inert, unreadable and unannounced.
   */
  setHeld(held: boolean): void;
}

export const TlToastContext = createContext<TlToastApi | null>(null);

const NOOP: TlToastApi = { push: () => {}, setRetry: () => {}, setHeld: () => {} };

export function useTlToasts(): TlToastApi {
  return useContext(TlToastContext) ?? NOOP;
}

export type { ToastSpec };
