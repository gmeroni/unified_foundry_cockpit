import type { Project } from './types';

/**
 * Rate cutoff. Projects created ON/AFTER this instant price flex effort at the
 * corrected USD→EUR rates (RateConfig.newFlex*); projects created before it keep
 * the legacy flex rates (RateConfig.flex*). Chosen so every pre-existing / seeded
 * project (created ~Mar–Apr 2026) falls before the cutoff, and any project added
 * from the rate fix onward falls after it.
 */
export const RATE_CUTOFF_ISO = '2026-08-31T00:00:00.000Z';

/**
 * Whether a project bills flex effort at the NEW (post-cutoff) rates. An empty or
 * missing `createdAt` sorts before the cutoff → legacy (safe default).
 */
export function usesNewRates(project: Pick<Project, 'createdAt'>): boolean {
  return project.createdAt >= RATE_CUTOFF_ISO;
}
