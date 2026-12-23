// Grab-to-pan arithmetic: the threshold, the velocity window and the decay.

import { describe, expect, it } from 'vitest';
import {
  FRAME_MS,
  GLIDE_MAX_MS,
  PAN_THRESHOLD,
  SAMPLE_WINDOW_MS,
  decayStep,
  glideDone,
  panStarted,
  pushSample,
  releaseVelocity,
  shouldGlide,
} from './pan';
import type { PanSample } from './pan';

describe('panStarted', () => {
  it('needs the full 4px on either axis', () => {
    expect(panStarted(3, 3)).toBe(false);
    expect(panStarted(PAN_THRESHOLD, 0)).toBe(true);
    expect(panStarted(0, -PAN_THRESHOLD)).toBe(true);
  });
});

describe('velocity sampling', () => {
  it('drops samples older than the window', () => {
    let s: PanSample[] = [];
    for (let t = 0; t <= 200; t += 20) s = pushSample(s, { t, x: t, y: 0 });
    expect(s[0]?.t).toBe(200 - SAMPLE_WINDOW_MS);
    expect(s.at(-1)?.t).toBe(200);
  });

  it('reads px per ms across the window', () => {
    const s: PanSample[] = [
      { t: 100, x: 0, y: 0 },
      { t: 140, x: 20, y: -10 },
      { t: 180, x: 40, y: -20 },
    ];
    const v = releaseVelocity(s, 180);
    expect(v.vx).toBeCloseTo(0.5);
    expect(v.vy).toBeCloseTo(-0.25);
    expect(shouldGlide(v)).toBe(true);
  });

  it('is zero when the hand rested before the release', () => {
    const s: PanSample[] = [
      { t: 0, x: 0, y: 0 },
      { t: 20, x: 50, y: 0 },
    ];
    expect(releaseVelocity(s, 20 + SAMPLE_WINDOW_MS + 1)).toEqual({ vx: 0, vy: 0 });
  });

  it('is zero with one sample or a repeated timestamp', () => {
    expect(releaseVelocity([{ t: 5, x: 1, y: 1 }], 5)).toEqual({ vx: 0, vy: 0 });
    const same: PanSample[] = [
      { t: 5, x: 1, y: 1 },
      { t: 5, x: 9, y: 9 },
    ];
    expect(releaseVelocity(same, 5)).toEqual({ vx: 0, vy: 0 });
  });

  it('does not glide off a slow release', () => {
    expect(shouldGlide({ vx: 0.05, vy: 0.05 })).toBe(false);
  });
});

describe('decayStep', () => {
  it('moves by velocity times dt, then applies 0.92 per 60 Hz frame', () => {
    const r = decayStep({ vx: 1, vy: -2 }, FRAME_MS);
    expect(r.dx).toBeCloseTo(FRAME_MS);
    expect(r.dy).toBeCloseTo(-2 * FRAME_MS);
    expect(r.next.vx).toBeCloseTo(0.92);
    expect(r.next.vy).toBeCloseTo(-1.84);
  });

  it('decays the same over two half frames as over one frame', () => {
    const half = decayStep(decayStep({ vx: 1, vy: 0 }, FRAME_MS / 2).next, FRAME_MS / 2);
    expect(half.next.vx).toBeCloseTo(0.92);
  });

  it('clamps a stalled frame', () => {
    expect(decayStep({ vx: 1, vy: 0 }, 5000).dx).toBeCloseTo(32);
  });

  it('ends under 0.02 px/ms or at 400ms', () => {
    expect(glideDone({ vx: 0.019, vy: 0 }, 10)).toBe(true);
    expect(glideDone({ vx: 1, vy: 0 }, GLIDE_MAX_MS)).toBe(true);
    expect(glideDone({ vx: 1, vy: 0 }, 100)).toBe(false);
  });
});
