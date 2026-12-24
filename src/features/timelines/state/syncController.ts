// The polling rules of a board, with no React in them: when is it worth asking
// the server for changes? Kept apart from useBoardSync so the rules can be tested
// against a fake document and fake timers.
//
// THE RULES (plan D9). Poll every 15 s, but only while the tab is visible AND the
// person was active in the last 5 minutes: a forgotten background tab must cost
// the server nothing (the Hobby invocation budget, and Neon idling). Poll at once
// on focus and on becoming visible again, because that is when a person comes
// back expecting fresh data. Never poll while a drag is in progress: a poll that
// lands mid-drag would move the row under the cursor.
//
// RETURNING TO THE TAB COUNTS AS ACTIVITY, so a tab left alone for an hour polls
// the moment it is looked at, and then keeps polling for the next 5 minutes.
//
// TWO MODES (RQ-0022). `poll` is the above, unchanged: a tab alone on a board
// stays in it and never asks the server to hold. `live` is entered when the
// last answer said the server would hold (`isLive()`: someone else is on the
// board): the controller asks again as soon as the previous request settles,
// under the same visible / active / not-dragging rules, so a colleague's edit
// arrives within about a second. A failed request backs off 2, 4, 8, then 15 s.
// The 15 s tick keeps running in both modes: it restarts a live chain that the
// rules paused, and it drives `background` (the workspace feed stays at 15 s).
//
// LEAVING ENDS THE HELD REQUEST. Hiding the tab or stopping the controller calls
// `abort`, so a held request does not keep billing server memory for a tab
// nobody is looking at.

export const POLL_INTERVAL_MS = 15_000;
export const ACTIVE_WINDOW_MS = 5 * 60_000;
/** Live-mode back-off after consecutive failures: 2 s, 4 s, 8 s, then 15 s. */
export const LIVE_BACKOFF_MS = [2_000, 4_000, 8_000, 15_000] as const;

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

interface Listenable {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface SyncEnv {
  doc: Listenable & { visibilityState: string };
  win: Listenable;
  now(): number;
}

export type SyncMode = 'poll' | 'live';

export interface SyncControllerOptions {
  /**
   * One request (the store's sync). Called only when the rules allow it. In live
   * mode it is awaited, and a result of `false` (the request failed) backs off;
   * anything else counts as success.
   */
  run(mode: SyncMode): unknown;
  isDragging(): boolean;
  /** Whether the last answer said the server will hold the next request. Default: never. */
  isLive?(): boolean;
  /** End a held request now (tab hidden, controller stopped). */
  abort?(): void;
  /** Called on every allowed 15 s tick and on coming back, in either mode. */
  background?(): void;
  /** Call `wake` when isLive or isDragging may have changed; returns the unsubscribe. */
  subscribe?(wake: () => void): () => void;
  env: SyncEnv;
}

/** Starts polling; returns the function that stops it. */
export function startSyncController(opts: SyncControllerOptions): () => void {
  const { env } = opts;
  const isLive = (): boolean => opts.isLive?.() ?? false;
  let lastActive = env.now();
  let stopped = false;
  let running = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const markActive = (): void => {
    lastActive = env.now();
  };
  const allowed = (): boolean =>
    !stopped &&
    env.doc.visibilityState === 'visible' &&
    !opts.isDragging() &&
    env.now() - lastActive <= ACTIVE_WINDOW_MS;

  const safeRun = (mode: SyncMode): Promise<unknown> => {
    try {
      return Promise.resolve(opts.run(mode)).catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  };

  /** A live request, never two at once; its answer chains the next, a failure backs off. */
  function liveStep(): void {
    if (running || retry !== null || !isLive() || !allowed()) return;
    running = true;
    void safeRun('live').then((outcome) => {
      running = false;
      if (stopped) return;
      if (outcome === false) {
        failures += 1;
        retry = setTimeout(
          () => {
            retry = null;
            liveStep();
          },
          LIVE_BACKOFF_MS[Math.min(failures, LIVE_BACKOFF_MS.length) - 1],
        );
        return;
      }
      failures = 0;
      liveStep();
    });
  }

  /** The 15 s poll, as before RQ-0022; an answer that says live starts the chain. */
  const poll = (): void => {
    if (env.doc.visibilityState !== 'visible') return;
    if (opts.isDragging()) return;
    opts.background?.();
    if (isLive() || running || retry !== null) {
      liveStep();
      return;
    }
    void safeRun('poll').then(() => {
      if (!stopped) liveStep();
    });
  };
  const tick = (): void => {
    if (env.now() - lastActive > ACTIVE_WINDOW_MS) return;
    poll();
  };
  const comeBack = (): void => {
    markActive();
    poll();
  };
  const onActivity = (): void => {
    const wasIdle = env.now() - lastActive > ACTIVE_WINDOW_MS;
    markActive();
    if (wasIdle) liveStep();
  };
  const onVisibility = (): void => {
    if (env.doc.visibilityState === 'visible') comeBack();
    else opts.abort?.();
  };

  for (const e of ACTIVITY_EVENTS) env.win.addEventListener(e, onActivity);
  env.win.addEventListener('focus', comeBack);
  env.doc.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(tick, POLL_INTERVAL_MS);
  const unsubscribe = opts.subscribe?.(() => liveStep());

  return () => {
    stopped = true;
    clearInterval(timer);
    if (retry !== null) clearTimeout(retry);
    unsubscribe?.();
    opts.abort?.();
    for (const e of ACTIVITY_EVENTS) env.win.removeEventListener(e, onActivity);
    env.win.removeEventListener('focus', comeBack);
    env.doc.removeEventListener('visibilitychange', onVisibility);
  };
}
