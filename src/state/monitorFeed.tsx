'use client';

// Delivery Monitor's data in the browser: the feed from GET /api/monitor and
// the changes the Monitor makes to it.
//
// NOT THE COCKPIT STORE. The Monitor stopped booting from the Financials
// snapshot in A3 (src/domain/monitor.ts says why), so it has no Zustand store,
// no autosave and no revision. What it holds is the feed the server computed,
// and a queue of ops the person has made that the server has not confirmed.
//
// WHAT THE PAGE SHOWS IS THE FEED WITH THE QUEUE APPLIED, using the same
// `applyMonitorOp` the server runs. A drag onto a name shows its rule at once,
// and when the server answers, its feed replaces the optimistic one. They
// cannot disagree about what a rule does, because it is one function.
//
// ONE OP IN FLIGHT AT A TIME. Each answer is the whole feed after that op. If two
// were in flight, the first answer would arrive without the second change and
// the page would flicker back to the old state. Sent in order, each answer
// reflects every op confirmed before it, and the ops still queued are applied
// over it.
//
// A REFUSED OP IS DROPPED, NOT RETRIED. The page shows why it was not saved, and
// the feed is fetched again so what is on screen is what is stored. The ops
// queued behind it are dropped too: each was made looking at a state that
// included the refused one.

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { applyMonitorOp, type MonitorFeed, type MonitorOp } from '@/domain/monitor';
import {
  fetchMonitorFeed,
  MonitorFailure,
  MonitorFeedContext,
  postMonitorOp,
  type MonitorFeedState,
} from './monitorFeedClient';

function withQueue(base: MonitorFeed | null, queue: readonly MonitorOp[]): MonitorFeed | null {
  return base === null ? null : queue.reduce((feed, op) => applyMonitorOp(feed, op), base);
}

export function MonitorFeedProvider({
  children,
  initial = null,
}: {
  children: ReactNode;
  /** A feed to start from without a request. Tests pass one; the page does not. */
  initial?: MonitorFeed | null;
}) {
  const [base, setBase] = useState<MonitorFeed | null>(initial);
  const [queue, setQueue] = useState<MonitorOp[]>([]);
  const [status, setStatus] = useState<MonitorFeedState['status']>(
    initial === null ? 'loading' : 'ready',
  );
  const [error, setError] = useState<MonitorFailure | null>(null);
  const [saveError, setSaveError] = useState<MonitorFailure | null>(null);
  const [nonce, setNonce] = useState(initial === null ? 0 : -1);
  const sending = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The read. `nonce` -1 means "started from `initial`": no request until a refresh.
  useEffect(() => {
    if (nonce < 0) return;
    let current = true;
    fetchMonitorFeed().then(
      (next) => {
        if (!current) return;
        setBase(next);
        setError(null);
        setStatus('ready');
      },
      (failure: unknown) => {
        if (!current) return;
        setError(
          failure instanceof MonitorFailure
            ? failure
            : new MonitorFailure('server', null, 'Unexpected failure reading Delivery Monitor.'),
        );
        setStatus((s) => (s === 'ready' ? s : 'error'));
      },
    );
    return () => {
      current = false;
    };
  }, [nonce]);

  // The writer: the head of the queue, one at a time.
  useEffect(() => {
    const head = queue[0];
    if (head === undefined || sending.current) return;
    sending.current = true;
    postMonitorOp(head).then(
      (stored) => {
        sending.current = false;
        if (!mounted.current) return;
        setBase(stored);
        setSaveError(null);
        setQueue((q) => q.slice(1));
      },
      (failure: unknown) => {
        sending.current = false;
        if (!mounted.current) return;
        setSaveError(
          failure instanceof MonitorFailure
            ? failure
            : new MonitorFailure('server', null, 'The change could not be saved.'),
        );
        setQueue([]);
        setNonce((n) => Math.max(n, 0) + 1);
      },
    );
  }, [queue]);

  const refresh = useCallback(() => setNonce((n) => Math.max(n, 0) + 1), []);
  const dismissSaveError = useCallback(() => setSaveError(null), []);

  const feed = withQueue(base, queue);
  const apply = useCallback(
    (op: MonitorOp) => {
      if (feed === null || applyMonitorOp(feed, op) === feed) return;
      setQueue((q) => [...q, op]);
    },
    [feed],
  );

  const value: MonitorFeedState = {
    status,
    feed,
    error,
    saving: queue.length > 0,
    saveError,
    refresh,
    apply,
    dismissSaveError,
  };
  return <MonitorFeedContext.Provider value={value}>{children}</MonitorFeedContext.Provider>;
}

/** The Monitor's save indicator for the bar, in the cockpit's `.savestate` look. */
export function MonitorSaveStatus() {
  const state = useContext(MonitorFeedContext);
  if (state === null || state.feed === null) return null;
  if (state.saving) {
    return (
      <div className="savestate savestate--saving">
        <span className="savestate__dot" aria-hidden="true" />
        <span className="savestate__label">Saving…</span>
      </div>
    );
  }
  if (state.saveError !== null) {
    return (
      <div className="savestate savestate--error" title={state.saveError.message}>
        <span className="savestate__dot" aria-hidden="true" />
        <span className="savestate__label">Not saved</span>
        <span className="savestate__detail">{state.saveError.message}</span>
      </div>
    );
  }
  return (
    <div className="savestate savestate--saved">
      <span className="savestate__dot" aria-hidden="true" />
      <span className="savestate__label">Saved</span>
    </div>
  );
}
