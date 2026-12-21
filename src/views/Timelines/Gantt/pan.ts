/**
 * The arithmetic of grab-to-pan: when a press becomes a pan, how fast the hand
 * was moving at release, and how the glide that follows decays (design.md
 * §4.7). Pure, so the feel is tested without a pointer or a frame clock.
 *
 * A PAN WRITES NOTHING. It moves the board scroller's scrollLeft / scrollTop and
 * nothing else, so unlike a bar drag it does not pause polling.
 *
 * VELOCITY IS A WINDOW, NOT A LAST-FRAME DELTA. A hand that stops before it
 * lets go must not fling: only samples from the last SAMPLE_WINDOW_MS count, and
 * a release after a pause finds none and reports zero.
 *
 * THE GLIDE IS EXPONENTIAL AND SHORT. Friction is 0.92 per 60 Hz frame,
 * rescaled by the real frame time so a 144 Hz display glides as far as a 60 Hz
 * one. It ends under MIN_SPEED or after GLIDE_MAX_MS, whichever comes first.
 */

/** The 4px a press must travel before it becomes a pan (same as a bar drag). */
export const PAN_THRESHOLD = 4;
/** Only pointer samples this recent shape the release velocity. */
export const SAMPLE_WINDOW_MS = 80;
/** Slower than this (px/ms) at release and there is no glide. */
export const GLIDE_START_SPEED = 0.1;
/** The glide stops when it decays under this (px/ms). */
export const MIN_SPEED = 0.02;
/** Per-frame velocity retention at 60 Hz. */
export const FRICTION = 0.92;
export const FRAME_MS = 1000 / 60;
/** No glide outlives this. */
export const GLIDE_MAX_MS = 400;
/** One frame's dt is clamped so a stalled tab does not leap. */
export const MAX_FRAME_MS = 32;

export interface PanSample {
  t: number;
  x: number;
  y: number;
}

export interface Velocity {
  vx: number;
  vy: number;
}

/** True once the pointer has travelled the threshold on either axis. */
export function panStarted(dx: number, dy: number): boolean {
  return Math.abs(dx) >= PAN_THRESHOLD || Math.abs(dy) >= PAN_THRESHOLD;
}

/** `samples` plus `next`, with everything older than the window dropped. */
export function pushSample(samples: readonly PanSample[], next: PanSample): PanSample[] {
  const out = samples.filter((s) => next.t - s.t <= SAMPLE_WINDOW_MS);
  out.push(next);
  return out;
}

/**
 * Pointer velocity in px/ms over the window ending at `now`. Zero when fewer
 * than two samples are recent enough, or they share a timestamp.
 */
export function releaseVelocity(samples: readonly PanSample[], now: number): Velocity {
  const recent = samples.filter((s) => now - s.t <= SAMPLE_WINDOW_MS);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (!first || !last || last.t - first.t <= 0) return { vx: 0, vy: 0 };
  const dt = last.t - first.t;
  return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
}

export const speedOf = (v: Velocity): number => Math.hypot(v.vx, v.vy);

/** A release this fast glides on; anything slower stops where the hand did. */
export function shouldGlide(v: Velocity): boolean {
  return speedOf(v) >= GLIDE_START_SPEED;
}

/**
 * One frame of the glide: the displacement over `dtMs` at the current velocity,
 * and the velocity after friction. Moving first then decaying, so the first
 * frame carries the release speed.
 */
export function decayStep(v: Velocity, dtMs: number): { dx: number; dy: number; next: Velocity } {
  const dt = Math.min(MAX_FRAME_MS, Math.max(0, dtMs));
  const k = Math.pow(FRICTION, dt / FRAME_MS);
  return { dx: v.vx * dt, dy: v.vy * dt, next: { vx: v.vx * k, vy: v.vy * k } };
}

/** The glide is over: too slow, or out of time. */
export function glideDone(v: Velocity, elapsedMs: number): boolean {
  return speedOf(v) < MIN_SPEED || elapsedMs >= GLIDE_MAX_MS;
}
