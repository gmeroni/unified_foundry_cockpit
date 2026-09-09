// Statements of Work — the contract registry.

import type { Sow } from '@/domain/types';
import type { Slice } from './types';
import { nextOrder, patchById, touch } from './shared';

export interface ContractSlice {
  addSow: (code: string, label?: string) => Sow;
  updateSow: (code: string, patch: { label?: string; overrideValue?: number | null }) => void;
  removeSow: (code: string) => void;
  reorderSows: (orderedCodes: string[]) => void;
}

export const createContractSlice: Slice<ContractSlice> = (set) => ({
  addSow: (code, label) => {
    let created!: Sow;
    set((state) => {
      created = {
        code,
        order: nextOrder(state.data.sows),
        ...(label !== undefined && { label }),
      };
      return { data: touch(state.data, { sows: [...state.data.sows, created] }) };
    });
    return created;
  },

  updateSow: (code, patch) =>
    set((state) => {
      const sows = patchById(state.data.sows, (s) => s.code === code, patch);
      return sows ? { data: touch(state.data, { sows }) } : state;
    }),

  removeSow: (code) =>
    set((state) => ({
      data: touch(state.data, { sows: state.data.sows.filter((s) => s.code !== code) }),
    })),

  reorderSows: (orderedCodes) =>
    set((state) => {
      const orderByCode = new Map(orderedCodes.map((c, i) => [c, i]));
      const sows = state.data.sows
        .map((s) => ({ ...s, order: orderByCode.get(s.code) ?? s.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(state.data, { sows }) };
    }),
});
