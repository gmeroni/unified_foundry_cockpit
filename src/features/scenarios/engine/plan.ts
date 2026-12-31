/**
 * A scenario's plan: what of an `AppState` a scenario is about, its canonical
 * text, and its fingerprint. docs/design/2026-12-scenarios.md is the design.
 *
 * A PLAN IS A WHOLE `AppState`. A scenario is a copy of the live Financials
 * snapshot that a person edits with the live editors, so it has to be the same
 * shape the editors and the engine read. What this file adds is the line
 * between the parts a scenario is ABOUT (`PlanContent`) and the parts that
 * belong to the live dataset however the scenario was edited:
 *
 *   schemaVersion, meta    the dataset's own; a stored plan carries them so the
 *                          import migration chain can read it later
 *   estimateMonths         a cache of the project horizons (src/state/slices/
 *                          shared.ts `unionEstimateMonths`), re-derived, never
 *                          compared
 *   planLinks              Delivery Monitor's (src/state/pageOwnership.ts)
 *   tagRules, deliveryConfig, burnArchive
 *                          Delivery Monitor settings a snapshot save does not
 *                          even store (db/snapshot.ts MONITOR_TABLES)
 *
 * THE FINGERPRINT ANSWERS ONE QUESTION: has the live plan moved since this
 * scenario was copied? 64-bit FNV-1a over the canonical text. Cheap, sync and
 * deterministic in node and the browser alike. NOT a security property: nothing
 * trusts it, it only decides what a list says.
 *
 * PORTABLE: relative imports with extensions and nothing that needs a bundler,
 * so db/ can load it under bare node (eslint.config.js lists it).
 */

import type { AppState } from '../../../domain/types.ts';

/** The `AppState` fields a scenario is about. Everything else is the live dataset's. */
export const PLAN_FIELDS = [
  'period',
  'skillProfiles',
  'resources',
  'allocations',
  'resourceQuarters',
  'projects',
  'estimateRows',
  'estimates',
  'sows',
  'rateConfig',
  'businessDayOverrides',
  'projectNames',
] as const satisfies ReadonlyArray<keyof AppState>;

export type PlanField = (typeof PLAN_FIELDS)[number];

/**
 * The fields a scenario never carries over, each with the reason. A `Record`
 * over the remaining keys, so a field added to `AppState` without deciding which
 * side it falls on does not compile.
 */
export const NOT_PLAN_FIELDS: Record<Exclude<keyof AppState, PlanField>, string> = {
  schemaVersion: 'the dataset version, not plan content',
  meta: 'the dataset details; updatedAt moves on every edit',
  estimateMonths: 'a cache of the project horizons, re-derived after a merge',
  planLinks: 'Delivery Monitor owns them',
  tagRules: 'Delivery Monitor settings, not stored by a snapshot save',
  deliveryConfig: 'Delivery Monitor settings, not stored by a snapshot save',
  burnArchive: 'Delivery Monitor settings, not stored by a snapshot save',
};

export type PlanContent = Pick<AppState, PlanField>;

/** The plan content of a snapshot: the fields in `PLAN_FIELDS`, nothing else. */
export function planContent(state: AppState): PlanContent {
  const out = {} as Record<PlanField, unknown>;
  for (const f of PLAN_FIELDS) out[f] = state[f];
  return out as PlanContent;
}

/**
 * The canonical text of a value: object keys sorted, `null` and `undefined`
 * dropped (so `null` and absent compare equal, the rule
 * src/state/pageOwnership.ts gives: the stored side is rebuilt from rows and
 * omits a NULL column the browser may hold as `null`). Array order is kept.
 */
export function canon(value: unknown): string {
  return (
    JSON.stringify(value === null ? undefined : value, (_key, v: unknown) => {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) {
        const item = (v as Record<string, unknown>)[k];
        if (item !== null && item !== undefined) sorted[k] = item;
      }
      return sorted;
    }) ?? 'undefined'
  );
}

/** Equal under `canon`. */
export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || canon(a) === canon(b);
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

/** 64-bit FNV-1a over the UTF-16 code units of `text`, as 16 hex digits. */
export function fnv1a64(text: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    // Two bytes per code unit, low then high: every unit contributes, so two
    // strings that differ only above 0xFF still hash apart.
    hash ^= BigInt(unit & 0xff);
    hash = (hash * FNV_PRIME) & MASK_64;
    hash ^= BigInt(unit >>> 8);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

/**
 * The fingerprint of a plan: FNV-1a of its content's canonical text, with the
 * sparse collections sorted first so their order (which means nothing) does not
 * move it. The ordered lists (`projects`, `resources`, ...) keep their order:
 * src/state/pageOwnership.ts counts a reorder of them as a change, so this does.
 */
export function planFingerprint(state: AppState): string {
  const content = planContent(state);
  const sortedCanon = (rows: readonly unknown[]) => rows.map(canon).sort();
  const text = canon({
    ...content,
    allocations: sortedCanon(content.allocations),
    estimates: sortedCanon(content.estimates),
    resourceQuarters: sortedCanon(content.resourceQuarters),
    businessDayOverrides: sortedCanon(content.businessDayOverrides),
  });
  return fnv1a64(text);
}

/**
 * A deep copy of a snapshot, detached from the one it came from: a scenario's
 * base and its first plan. JSON, because a plan is JSON on the wire and in the
 * database anyway, and a copy that survives `structuredClone` but not a round
 * trip would be a copy the server cannot store.
 */
export function copyPlan(state: AppState): AppState {
  return JSON.parse(JSON.stringify(state)) as AppState;
}
