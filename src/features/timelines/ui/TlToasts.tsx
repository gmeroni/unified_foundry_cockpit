'use client';

// The one toast region of a Timelines page (design.md §6.12): `role="region"`
// labelled "Notifications", newest at the bottom, at most three visible. It hears
// every TimelinesEvent on the shared bus, maps each through toastFor, and offers
// the same `push` to views for the toasts that are not store events.
//
// EACH TOAST IS `popover="manual"`, shown in the top layer so a drawer or the
// selection bar never covers it (persistent-toast-notifications.md). Where the
// Popover API is absent (jsdom, old engines) the element is simply in flow.
//
// ANNOUNCED ONCE. `ariaNotify()` when the engine has it, else the toast's own
// text inside the region, which is a live region; "Actions available" is appended
// when an action exists. Nothing is announced twice because the visible toast text
// is `aria-hidden` while ariaNotify carries the message.
//
// TIMERS PAUSE WHILE HOVERED OR FOCUSED. Info and success leave after 8 s, errors
// stay. A timer lives in the toast component and is restarted by `key`, so a
// replaced toast gets a fresh 8 s.
//
// HELD WHILE A MODAL IS OPEN (design.md §6.1). `setHeld(true)` while the item
// drawer is open: the queue keeps filling, nothing shows, and the newest three
// appear (with fresh timers, announced then) when the drawer closes.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CloseIcon } from '@/components/ui';
import { useTimelinesEvents } from '@/features/timelines/state';
import type { TimelinesEvent } from '@/features/timelines/state';
import { TlToastContext } from './toastContext';
import type { TlToastApi } from './toastContext';
import {
  EMPTY_TOAST_QUEUE,
  TOAST_LIFETIME_MS,
  dismissToast,
  pushToast,
  toastFor,
  visibleToasts,
} from './toastModel';
import type { QueuedToast, ToastContext, ToastSpec } from './toastModel';

type Action = { type: 'push'; spec: ToastSpec; now: number } | { type: 'dismiss'; id: number };

function reducer(state: typeof EMPTY_TOAST_QUEUE, action: Action) {
  return action.type === 'push'
    ? pushToast(state, action.spec, action.now)
    : dismissToast(state, action.id);
}

interface AriaNotifier {
  ariaNotify?: (message: string) => void;
}

function notify(message: string): void {
  const doc = typeof document !== 'undefined' ? (document as unknown as AriaNotifier) : null;
  doc?.ariaNotify?.(message);
}

function ToastItem({ toast, onDismiss }: { toast: QueuedToast; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const sticky = toast.tone === 'error';

  useEffect(() => {
    const el = ref.current;
    if (el && typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
      try {
        el.showPopover();
      } catch {
        // Already shown or not connected yet; the toast stays in flow.
      }
    }
  }, []);

  useEffect(() => {
    notify(toast.action ? `${toast.message} Actions available.` : toast.message);
  }, [toast.message, toast.action]);

  useEffect(() => {
    if (sticky || paused) return;
    const t = window.setTimeout(() => onDismiss(toast.id), TOAST_LIFETIME_MS);
    return () => window.clearTimeout(t);
  }, [sticky, paused, toast.id, onDismiss]);

  const hasNotify = typeof document !== 'undefined' && 'ariaNotify' in document;

  return (
    <div
      ref={ref}
      popover="manual"
      className="tl-toast"
      data-tone={toast.tone}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="tl-toast__mark" aria-hidden="true">
        {toast.tone === 'error' ? '!' : toast.tone === 'success' ? '\u2713' : 'i'}
      </span>
      <p className="tl-toast__msg" aria-hidden={hasNotify || undefined}>
        {toast.message}
        {toast.action && !hasNotify ? <span className="tl-sr"> Actions available.</span> : null}
      </p>
      {toast.action ? (
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--sm tl-toast__action"
          onClick={() => {
            toast.action?.run();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <button
        type="button"
        className="tl-toast__close"
        aria-label="Dismiss"
        onClick={() => onDismiss(toast.id)}
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}

export interface TlToastsProps {
  /** Wraps the page; the region and the push API are provided to it. */
  children: ReactNode;
  context: Omit<ToastContext, 'retry'>;
  /** The selection bar is open: toasts sit higher. */
  raised?: boolean;
}

export function TlToasts({ children, context, raised = false }: TlToastsProps) {
  const [state, dispatch] = useReducer(reducer, EMPTY_TOAST_QUEUE);
  const ctxRef = useRef(context);
  const retryRef = useRef<(() => void) | null>(null);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    ctxRef.current = context;
  });

  const push = useCallback((spec: ToastSpec) => {
    dispatch({ type: 'push', spec, now: Date.now() });
  }, []);
  const dismiss = useCallback((id: number) => dispatch({ type: 'dismiss', id }), []);

  useTimelinesEvents((event: TimelinesEvent) => {
    const spec = toastFor(event, { ...ctxRef.current, retry: () => retryRef.current?.() });
    if (spec) push(spec);
  });

  const api = useMemo<TlToastApi>(
    () => ({
      push,
      setRetry: (fn) => {
        retryRef.current = fn;
      },
      setHeld,
    }),
    [push],
  );
  const shown = held ? [] : visibleToasts(state);

  return (
    <TlToastContext.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="tl-toasts"
        data-raised={raised || undefined}
      >
        {shown.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </TlToastContext.Provider>
  );
}
