// server/timelines/live.ts: the kill switch and the hold loop's three exits.

import { afterEach, describe, expect, it } from 'vitest';
import { holdUntilChanged, liveSyncEnabled, setLiveTimingForTests } from './live.ts';

afterEach(() => setLiveTimingForTests(null));

describe('liveSyncEnabled', () => {
  it('is on unless TL_LIVE_SYNC says off', () => {
    expect(liveSyncEnabled({})).toBe(true);
    expect(liveSyncEnabled({ TL_LIVE_SYNC: 'on' })).toBe(true);
    expect(liveSyncEnabled({ TL_LIVE_SYNC: '' })).toBe(true);
    expect(liveSyncEnabled({ TL_LIVE_SYNC: 'off' })).toBe(false);
    expect(liveSyncEnabled({ TL_LIVE_SYNC: ' OFF ' })).toBe(false);
  });
});

describe('holdUntilChanged', () => {
  it('checks once per interval and stops when told something changed', async () => {
    let t = 0;
    const slept: number[] = [];
    setLiveTimingForTests({
      holdMs: 20_000,
      checkMs: 1_000,
      now: () => t,
      sleep: async (ms) => {
        slept.push(ms);
        t += ms;
      },
    });
    let checks = 0;
    const why = await holdUntilChanged(async () => ++checks === 3, new AbortController().signal);
    expect(why).toBe('changed');
    expect(slept).toEqual([1000, 1000, 1000]);
  });

  it('times out at the hold, never sleeping past it', async () => {
    let t = 0;
    const slept: number[] = [];
    setLiveTimingForTests({
      holdMs: 2_500,
      checkMs: 1_000,
      now: () => t,
      sleep: async (ms) => {
        slept.push(ms);
        t += ms;
      },
    });
    expect(await holdUntilChanged(async () => false, new AbortController().signal)).toBe('timeout');
    expect(slept).toEqual([1000, 1000, 500]);
  });

  it('stops without another check once the signal aborts', async () => {
    const leave = new AbortController();
    setLiveTimingForTests({ holdMs: 5_000, checkMs: 1_000 });
    let checks = 0;
    setTimeout(() => leave.abort(), 20);
    const t = Date.now();
    expect(
      await holdUntilChanged(async () => {
        checks++;
        return false;
      }, leave.signal),
    ).toBe('aborted');
    expect(checks).toBe(0);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
