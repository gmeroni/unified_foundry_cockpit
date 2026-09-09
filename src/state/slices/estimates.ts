// T4 estimate rows (Project x Role) and their sparse monthly FTE cells.

import type { Estimate, EstimateRow, ID, MonthKey } from '@/domain/types';
import { newId } from '@/lib/ids';
import type { Slice } from './types';
import { nextOrder, patchById, touch, upsertCell } from './shared';

export interface EstimatesSlice {
  addEstimateRow: (projectId: ID, roleLabel: string, skillProfileId: ID) => EstimateRow;
  updateEstimateRow: (id: ID, patch: { roleLabel?: string; skillProfileId?: ID }) => void;
  /** Set a row's flat €/day rate override, or null to restore the auto tiered rate. */
  setRowRateOverride: (rowId: ID, rate: number | null) => void;
  removeEstimateRow: (id: ID) => void;

  /** Sparse: fte <= 0 clears the cell. The hottest mutator in the app. */
  setEstimate: (rowId: ID, monthKey: MonthKey, fte: number) => void;
}

export const createEstimatesSlice: Slice<EstimatesSlice> = (set) => ({
  addEstimateRow: (projectId, roleLabel, skillProfileId) => {
    let created!: EstimateRow;
    set((state) => {
      const siblings = state.data.estimateRows.filter((r) => r.projectId === projectId);
      created = {
        id: newId(),
        projectId,
        roleLabel,
        skillProfileId,
        order: nextOrder(siblings),
        rateOverride: null,
      };
      return { data: touch(state.data, { estimateRows: [...state.data.estimateRows, created] }) };
    });
    return created;
  },

  updateEstimateRow: (id, patch) =>
    set((state) => {
      const estimateRows = patchById(state.data.estimateRows, (r) => r.id === id, patch);
      return estimateRows ? { data: touch(state.data, { estimateRows }) } : state;
    }),

  setRowRateOverride: (rowId, rate) =>
    set((state) => {
      const estimateRows = patchById(state.data.estimateRows, (r) => r.id === rowId, {
        rateOverride: rate,
      });
      return estimateRows ? { data: touch(state.data, { estimateRows }) } : state;
    }),

  removeEstimateRow: (id) =>
    set((state) => ({
      data: touch(state.data, {
        estimateRows: state.data.estimateRows.filter((r) => r.id !== id),
        estimates: state.data.estimates.filter((e) => e.rowId !== id),
      }),
    })),

  setEstimate: (rowId, monthKey, fte) =>
    set((state) => {
      const hit = (e: Estimate) => e.rowId === rowId && e.monthKey === monthKey;
      const estimates = upsertCell(
        state.data.estimates,
        hit,
        fte > 0 ? { rowId, monthKey, fte } : null,
        (existing) => existing.fte === fte,
      );
      return estimates ? { data: touch(state.data, { estimates }) } : state;
    }),
});
