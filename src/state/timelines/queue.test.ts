// The op queue against a scripted sender and fake timers: serial sending, the
// same opId on every retry, backoff, and the halt/drop split.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TlOpResult } from '@/domain/timelines';
import { TimelinesApiError } from './api';
import { SERVER_ATTEMPTS, createOpQueue } from './queue';
import type { QueueStatus } from './queue';
import type { TimelinesFailureCode } from './types';
import { result } from './testkit';

interface B {
  opId: string;
  ops: number[];
}

const fail = (code: TimelinesFailureCode, status: number | null = null): TimelinesApiError =>
  new TimelinesApiError({ code, status, message: code });

function setup(send: (b: B, n: number) => Promise<TlOpResult> | TlOpResult) {
  const calls: { opId: string; at: number }[] = [];
  const attempts = new Map<string, number>();
  const log = {
    results: [] as string[],
    dropped: [] as string[],
    statuses: [] as QueueStatus[],
    signedOut: 0,
    forbidden: 0,
    offline: [] as number[],
    drained: 0,
  };
  const q = createOpQueue<B>({
    send: async (b) => {
      const n = (attempts.get(b.opId) ?? 0) + 1;
      attempts.set(b.opId, n);
      calls.push({ opId: b.opId, at: Date.now() });
      return send(b, n);
    },
    onResult: (b) => log.results.push(b.opId),
    onDropped: (b) => log.dropped.push(b.opId),
    onStatus: (s) => log.statuses.push(s),
    onSignedOut: () => (log.signedOut += 1),
    onForbidden: () => (log.forbidden += 1),
    onOffline: (n) => log.offline.push(n),
    onDrained: () => (log.drained += 1),
  });
  return { q, calls, log };
}

const ok = (): TlOpResult => result({ rev: 2, applied: [0] });

describe('op queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends one batch at a time, in order', async () => {
    let release: (() => void) | undefined;
    const { q, calls, log } = setup((b) =>
      b.opId === 'x1' ? new Promise((r) => (release = () => r(ok()))) : ok(),
    );
    q.enqueue({ opId: 'x1', ops: [1] });
    q.enqueue({ opId: 'x2', ops: [2] });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.opId)).toEqual(['x1']);
    release?.();
    await q.idle();
    expect(calls.map((c) => c.opId)).toEqual(['x1', 'x2']);
    expect(log.results).toEqual(['x1', 'x2']);
    expect(log.drained).toBe(1);
  });

  it('retries a network failure with the SAME opId at 1s, 2s, 4s', async () => {
    const { q, calls, log } = setup((_b, n) => {
      if (n < 4) throw fail('network');
      return ok();
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(4000);
    expect(calls).toHaveLength(4);
    await q.idle();
    expect(new Set(calls.map((c) => c.opId))).toEqual(new Set(['x1']));
    expect(log.results).toEqual(['x1']);
    expect(log.offline).toEqual([1]);
  });

  it('caps the backoff at 30 s and reports offline once per outage', async () => {
    const { q, calls, log } = setup(() => {
      throw fail('network');
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(0);
    // 1+2+4+8+16 = 31 s to the 6th attempt, then 30 s each.
    await vi.advanceTimersByTimeAsync(31_000);
    const before = calls.length;
    expect(before).toBe(6);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(calls).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(before + 1);
    expect(log.offline).toHaveLength(1);
    expect(log.statuses.at(-1)).toMatchObject({ state: 'offline', pending: 1 });
  });

  it('a sick server (503/500) retries too but reads as error, not offline', async () => {
    const { q, calls, log } = setup((_b, n) => {
      if (n === 1) throw fail('unavailable', 503);
      if (n === 2) throw fail('server', 500);
      return ok();
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(0);
    expect(log.statuses.at(-1)?.state).toBe('error');
    await vi.advanceTimersByTimeAsync(3000);
    await q.idle();
    expect(calls).toHaveLength(3);
    expect(log.offline).toHaveLength(0);
    expect(log.statuses.at(-1)).toMatchObject({ state: 'saved', pending: 0 });
  });

  it('401 halts, keeps the batches, and resume() replays them with the same opId', async () => {
    let signedIn = false;
    const { q, calls, log } = setup(() => {
      if (!signedIn) throw fail('unauthenticated', 401);
      return ok();
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    q.enqueue({ opId: 'x2', ops: [2] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(log.signedOut).toBe(1);
    expect(q.snapshot().map((b) => b.opId)).toEqual(['x1', 'x2']);
    expect(log.statuses.at(-1)).toMatchObject({ state: 'error', halted: 'auth', pending: 2 });

    signedIn = true;
    q.resume();
    await q.idle();
    expect(calls.map((c) => c.opId)).toEqual(['x1', 'x1', 'x2']);
    expect(log.results).toEqual(['x1', 'x2']);
  });

  it('403 halts and calls onForbidden', async () => {
    const { q, calls, log } = setup(() => {
      throw fail('forbidden', 403);
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(log.forbidden).toBe(1);
    expect(q.pending()).toBe(1);
  });

  it('drops a batch the server will never take and carries on with the next', async () => {
    const { q, log } = setup((b) => {
      if (b.opId === 'bad') throw fail('invalid', 400);
      return ok();
    });
    q.enqueue({ opId: 'bad', ops: [1] });
    q.enqueue({ opId: 'good', ops: [2] });
    await q.idle();
    expect(log.dropped).toEqual(['bad']);
    expect(log.results).toEqual(['good']);
  });

  it('drops a batch after SERVER_ATTEMPTS 5xx answers so later edits still save', async () => {
    const { q, calls, log } = setup((b) => {
      if (b.opId === 'buggy') throw fail('server', 500);
      return ok();
    });
    q.enqueue({ opId: 'buggy', ops: [1] });
    q.enqueue({ opId: 'next', ops: [2] });
    await vi.advanceTimersByTimeAsync(120_000);
    await q.idle();
    expect(calls.filter((c) => c.opId === 'buggy')).toHaveLength(SERVER_ATTEMPTS);
    expect(log.dropped).toEqual(['buggy']);
    expect(log.results).toEqual(['next']);
  });

  it('keeps retrying a network failure without a cap', async () => {
    const { q, calls } = setup(() => {
      throw fail('network');
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls.length).toBeGreaterThan(SERVER_ATTEMPTS);
    expect(q.pending()).toBe(1);
    q.clear();
    await q.idle();
  });

  it('clear() forgets everything unresolved', async () => {
    const { q } = setup(() => {
      throw fail('network');
    });
    q.enqueue({ opId: 'x1', ops: [1] });
    await vi.advanceTimersByTimeAsync(0);
    q.clear();
    expect(q.pending()).toBe(0);
    await q.idle();
  });

  it('a throwing result handler does not wedge the queue', async () => {
    const results: string[] = [];
    const q = createOpQueue<B>({
      send: async () => ok(),
      onResult: (b) => {
        results.push(b.opId);
        throw new Error('handler bug');
      },
      onDropped: () => undefined,
      onStatus: () => undefined,
      onSignedOut: () => undefined,
      onForbidden: () => undefined,
      onOffline: () => undefined,
    });
    q.enqueue({ opId: 'a', ops: [] });
    q.enqueue({ opId: 'b', ops: [] });
    await q.idle();
    expect(results).toEqual(['a', 'b']);
  });
});
