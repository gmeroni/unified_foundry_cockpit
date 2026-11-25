// Statements of Work — the contract registry.

import type { Sow } from '@/domain/types';
import { isIsoDate, isTermOrdered, SOW_OWNER_MAX_LENGTH } from '@/domain/sowFields';
import { sowReferences, type SowReference } from '@/derive/sowReferences';
import type { Slice } from './types';
import { isNoopPatch, nextOrder, patchById, touch } from './shared';

/** `removeSow`'s answer. Refused = `references` lists every project still naming the code. */
export interface RemoveSowResult {
  ok: boolean;
  references?: SowReference[];
}

/**
 * What `updateSow` may change. `null` (or, for `owner`, an empty or all-blank
 * string) CLEARS a field: the key is removed from the stored Sow, which is the
 * shape db/snapshot.ts reads back for a NULL column, so a cleared field and a
 * never-set one are the same object.
 */
export interface SowPatch {
  label?: string;
  overrideValue?: number | null;
  owner?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

export interface ContractSlice {
  /**
   * Register a Work Order. REFUSED (null, state untouched) for a blank code or
   * one already in the registry: `sow.code` is the primary key, so a duplicate
   * would 400 every save until one copy was removed.
   */
  addSow: (code: string, label?: string) => Sow | null;
  /**
   * Patch one Work Order. A NO-OP — the same state back — when the patch would
   * store something db/wire.ts refuses: a date that is not a real 'YYYY-MM-DD'
   * calendar date, an end before the start (against the patched start, if the
   * same patch moves it), or an owner over SOW_OWNER_MAX_LENGTH. Refused here
   * rather than trusted to the UI, because one bad row 400s the whole autosave.
   */
  updateSow: (code: string, patch: SowPatch) => void;
  /**
   * Take a Work Order out of the registry. REFUSED while any project names it,
   * archived ones and out-of-span quarters included (src/derive/sowReferences.ts
   * says why): the database's foreign keys would refuse the next save, and every
   * save after it.
   */
  removeSow: (code: string) => RemoveSowResult;
  reorderSows: (orderedCodes: string[]) => void;
}

const TERM_KEYS = ['owner', 'startDate', 'endDate'] as const;

/** The Sow `patch` produces, or null if the patch must be refused. */
function applySowPatch(sow: Sow, patch: SowPatch): Sow | null {
  const { owner, startDate, endDate, ...rest } = patch;
  const next: Sow = { ...sow, ...rest };
  const values: Record<(typeof TERM_KEYS)[number], string | null | undefined> = {
    owner: typeof owner === 'string' ? owner.trim() : owner,
    startDate,
    endDate,
  };
  for (const key of TERM_KEYS) {
    if (!(key in patch)) continue;
    const value = values[key];
    if (value === null || value === undefined || value === '') delete next[key];
    else next[key] = value;
  }
  if (next.owner != null && next.owner.length > SOW_OWNER_MAX_LENGTH) return null;
  if (next.startDate != null && !isIsoDate(next.startDate)) return null;
  if (next.endDate != null && !isIsoDate(next.endDate)) return null;
  if (!isTermOrdered(next.startDate, next.endDate)) return null;
  return next;
}

export const createContractSlice: Slice<ContractSlice> = (set) => ({
  addSow: (code, label) => {
    let created: Sow | null = null;
    set((state) => {
      if (code.trim() === '' || state.data.sows.some((s) => s.code === code)) return state;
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
      const touchesTerm = TERM_KEYS.some((k) => k in patch);
      if (!touchesTerm) {
        const sows = patchById(state.data.sows, (s) => s.code === code, patch);
        return sows ? { data: touch(state.data, { sows }) } : state;
      }
      const index = state.data.sows.findIndex((s) => s.code === code);
      if (index < 0) return state;
      const current = state.data.sows[index]!;
      const next = applySowPatch(current, patch);
      if (next === null) return state;
      // Same keys, same values => no new snapshot, so a blur that changed
      // nothing costs no save.
      const sameKeys = Object.keys(next).length === Object.keys(current).length;
      if (sameKeys && isNoopPatch(current, next)) return state;
      const sows = state.data.sows.slice();
      sows[index] = next;
      return { data: touch(state.data, { sows }) };
    }),

  removeSow: (code) => {
    let result: RemoveSowResult = { ok: true };
    set((state) => {
      const references = sowReferences(state.data.projects, code);
      if (references.length > 0) {
        result = { ok: false, references };
        return state;
      }
      return {
        data: touch(state.data, { sows: state.data.sows.filter((s) => s.code !== code) }),
      };
    });
    return result;
  },

  reorderSows: (orderedCodes) =>
    set((state) => {
      const orderByCode = new Map(orderedCodes.map((c, i) => [c, i]));
      const sows = state.data.sows
        .map((s) => ({ ...s, order: orderByCode.get(s.code) ?? s.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(state.data, { sows }) };
    }),
});
