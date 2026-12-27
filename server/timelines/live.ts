// Live sync for Project Planning boards (RQ-0022): the knobs of the held
// change-feed request in app/api/timelines/boards/[boardId]/changes/route.ts.
//
// HELD ONLY WHILE OTHERS ARE PRESENT. A held request bills its function's
// provisioned memory for as long as it is held, and on Vercel Hobby going over
// the month's allowance pauses the whole cockpit. So the server holds a request
// only when another tab was on the board in the last PRESENCE_TTL_MS; a tab
// alone gets an immediate answer with `live: false` and keeps the 15 s check.
//
// THE BRAKE. `TL_LIVE_SYNC=off` in the environment and the server never holds:
// every answer says `live: false`, and every client falls back to the 15 s
// check with no client deploy. Any other value, or none, means on.
//
// A CAP PER PERSON. `acquireHold(sub)` lets one signed-in person hold at most
// MAX_HOLDS_PER_SUB requests at once; past it the route answers at once with
// the normal "nothing yet" feed and the client simply polls again (a held
// request is an optimisation, never a requirement). The counter is IN PROCESS,
// so under Fluid compute it is per instance: a person spread over N instances
// could hold N times the cap. That is still enough: each hold is bounded by
// LIVE_HOLD_MS and every instance enforces its own cap, so the total grows
// with the instance count Vercel chooses, not with how many requests a script
// sends; and the staff population is small and signed-in. A shared counter
// would cost a query per poll, which is the load the cap exists to avoid.

/** How long a held request waits for a change before answering with nothing. */
export const LIVE_HOLD_MS = 20_000;
/** How often a held request re-reads the board's rev and presence. */
export const LIVE_CHECK_MS = 1_000;

/** Held change-feed requests one person may have open at once, per server instance. */
export const MAX_HOLDS_PER_SUB = 4;

const holds = new Map<string, number>();

/**
 * Take one hold slot for `sub`; the release function, or null when the person
 * is at the cap. The release is idempotent: call it in a `finally`.
 */
export function acquireHold(sub: string): (() => void) | null {
  const n = holds.get(sub) ?? 0;
  if (n >= MAX_HOLDS_PER_SUB) return null;
  holds.set(sub, n + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (holds.get(sub) ?? 1) - 1;
    if (left <= 0) holds.delete(sub);
    else holds.set(sub, left);
  };
}

/** For tests: how many holds `sub` has open. */
export function holdsOpenForTests(sub: string): number {
  return holds.get(sub) ?? 0;
}

/** Whether the server may hold change-feed requests: `TL_LIVE_SYNC` is not `off`. */
export function liveSyncEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.TL_LIVE_SYNC ?? '').trim().toLowerCase() !== 'off';
}

/**
 * The clock a held request runs on. Tests swap it (`setLiveTimingForTests`)
 * for a short hold; nothing else changes it.
 */
export interface LiveTiming {
  holdMs: number;
  checkMs: number;
  now: () => number;
  /** Resolve after `ms`, or at once when `signal` aborts. Never rejects. */
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

const DEFAULT_TIMING: LiveTiming = {
  holdMs: LIVE_HOLD_MS,
  checkMs: LIVE_CHECK_MS,
  now: () => Date.now(),
  sleep: abortableSleep,
};

let timing: LiveTiming = DEFAULT_TIMING;

export function liveTiming(): LiveTiming {
  return timing;
}

/** For tests: a shorter hold or a fake clock; `null` puts the defaults back. */
export function setLiveTimingForTests(next: Partial<LiveTiming> | null): void {
  timing = next === null ? DEFAULT_TIMING : { ...DEFAULT_TIMING, ...next };
}

/**
 * Wait until `changed()` says so, the hold ends or `signal` aborts. `changed`
 * runs once per check, AFTER each sleep, so no query is open while it waits
 * (a local PGlite has one connection, and a held loop must not starve it).
 * Resolves with why it stopped.
 */
export async function holdUntilChanged(
  changed: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<'changed' | 'timeout' | 'aborted'> {
  const t = timing;
  const deadline = t.now() + t.holdMs;
  for (;;) {
    const left = deadline - t.now();
    if (left <= 0) return 'timeout';
    await t.sleep(Math.min(t.checkMs, left), signal);
    if (signal.aborted) return 'aborted';
    if (await changed()) return 'changed';
  }
}
