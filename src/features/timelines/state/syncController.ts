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

export const POLL_INTERVAL_MS = 15_000;
export const ACTIVE_WINDOW_MS = 5 * 60_000;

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

export interface SyncControllerOptions {
  /** One poll (the store's sync). Called only when the rules allow it. */
  run(): void;
  isDragging(): boolean;
  env: SyncEnv;
}

/** Starts polling; returns the function that stops it. */
export function startSyncController(opts: SyncControllerOptions): () => void {
  const { env } = opts;
  let lastActive = env.now();

  const markActive = (): void => {
    lastActive = env.now();
  };
  const poll = (): void => {
    if (env.doc.visibilityState !== 'visible') return;
    if (opts.isDragging()) return;
    opts.run();
  };
  const tick = (): void => {
    if (env.now() - lastActive > ACTIVE_WINDOW_MS) return;
    poll();
  };
  const comeBack = (): void => {
    markActive();
    poll();
  };
  const onVisibility = (): void => {
    if (env.doc.visibilityState === 'visible') comeBack();
  };

  for (const e of ACTIVITY_EVENTS) env.win.addEventListener(e, markActive);
  env.win.addEventListener('focus', comeBack);
  env.doc.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(tick, POLL_INTERVAL_MS);

  return () => {
    clearInterval(timer);
    for (const e of ACTIVITY_EVENTS) env.win.removeEventListener(e, markActive);
    env.win.removeEventListener('focus', comeBack);
    env.doc.removeEventListener('visibilitychange', onVisibility);
  };
}
