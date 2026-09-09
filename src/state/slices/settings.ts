// Whole-snapshot replacement, the rate card, and business-day overrides.

import type { AppState, BusinessDayOverride, MonthKey, RateConfig } from '@/domain/types';
import { seedState } from '@/state/seed';
import type { Slice } from './types';
import { isNoopPatch, touch, upsertCell, withProjects } from './shared';

export interface SettingsSlice {
  /** Adopt an imported / server snapshot wholesale. */
  replaceAll: (next: AppState) => void;
  resetToSeed: () => void;
  updateRateConfig: (patch: Partial<RateConfig>) => void;
  /** Sparse: null clears the override and restores the computed Mon–Fri count. */
  setBusinessDayOverride: (monthKey: MonthKey, businessDays: number | null) => void;
}

export const createSettingsSlice: Slice<SettingsSlice> = (set) => ({
  // Both entry points re-derive the cached global horizon rather than trusting
  // the incoming one. An imported file (or an older seed) can carry a union that
  // no longer matches its projects, and it used to stay stale until the next
  // project edit happened to recompute it.
  replaceAll: (next) => set({ data: withProjects(next, next.projects) }),

  resetToSeed: () =>
    set(() => {
      const seed = seedState();
      return { data: withProjects(seed, seed.projects) };
    }),

  updateRateConfig: (patch) =>
    set((state) => {
      if (isNoopPatch(state.data.rateConfig, patch)) return state;
      return { data: touch(state.data, { rateConfig: { ...state.data.rateConfig, ...patch } }) };
    }),

  setBusinessDayOverride: (monthKey, businessDays) =>
    set((state) => {
      const hit = (o: BusinessDayOverride) => o.monthKey === monthKey;
      const businessDayOverrides = upsertCell(
        state.data.businessDayOverrides,
        hit,
        businessDays === null ? null : { monthKey, businessDays },
        (existing) => existing.businessDays === businessDays,
      );
      return businessDayOverrides ? { data: touch(state.data, { businessDayOverrides }) } : state;
    }),
});
