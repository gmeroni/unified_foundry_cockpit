// Shape validation for AppState. Every check is defensive and NEVER throws;
// problems are accumulated as human-readable strings. This is the gate that
// migrated / imported data must pass before it is accepted into the store.

import type { FundingSource } from '@/domain/types';
import { FUNDING_SOURCES } from '@/domain/period';
import { APP_STATE_COLLECTIONS, RATE_NUMERIC_KEYS } from '@/domain/generated';
import { normaliseProjectName, projectNameKey } from '@/derive/projectNames';
import { isIsoDate, isTermOrdered, isValidOwner, SOW_OWNER_MAX_LENGTH } from '@/domain/sowFields';

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A finite number >= 0. */
export function validateFte(n: unknown): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/** A finite number >= 0. */
export function validateMoney(n: unknown): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

// Both lists are GENERATED from db/schema.sql (scripts/gen-types.mjs). They used
// to be hand-maintained here — and a third copy of the rate fields lived in
// RateConfigPanel — so a new collection could reach the engine unvalidated.

/**
 * Per-element checks for the collections. Anything not listed is checked only
 * for being an array; the two SPARSE cell collections are here because they are
 * the ones that used to slip through: `{"rowId": null, "fte": "abc"}` passed
 * validation and put NaN through every total downstream.
 */
const ELEMENT_CHECKS: Partial<
  Record<
    (typeof APP_STATE_COLLECTIONS)[number],
    (v: Record<string, unknown>, i: number, push: (m: string) => void) => void
  >
> = {
  allocations: (a, i, push) => {
    if (typeof a.resourceId !== 'string') push(`allocations[${i}].resourceId must be a string`);
    if (typeof a.weekKey !== 'string') push(`allocations[${i}].weekKey must be a string`);
    if (!validateFte(a.fte)) push(`allocations[${i}].fte must be a finite number >= 0`);
  },
  // This map is Partial<Record<...>>, so omitting an entry is not a compile
  // error -- the collection just goes unchecked, silently. The
  // APP_STATE_COLLECTIONS test in validation.test.ts is what makes that loud.
  resourceQuarters: (m, i, push) => {
    if (typeof m.resourceId !== 'string')
      push(`resourceQuarters[${i}].resourceId must be a string`);
    if (typeof m.quarterKey !== 'string')
      push(`resourceQuarters[${i}].quarterKey must be a string`);
  },
  estimates: (e, i, push) => {
    if (typeof e.rowId !== 'string') push(`estimates[${i}].rowId must be a string`);
    if (typeof e.monthKey !== 'string') push(`estimates[${i}].monthKey must be a string`);
    if (!validateFte(e.fte)) push(`estimates[${i}].fte must be a finite number >= 0`);
  },
  skillProfiles: (s, i, push) => {
    if (typeof s.id !== 'string') push(`skillProfiles[${i}].id must be a string`);
    if (typeof s.name !== 'string') push(`skillProfiles[${i}].name must be a string`);
    if (typeof s.premiumFlex !== 'boolean')
      push(`skillProfiles[${i}].premiumFlex must be a boolean`);
  },
  resources: (r, i, push) => {
    if (typeof r.id !== 'string') push(`resources[${i}].id must be a string`);
    if (typeof r.name !== 'string') push(`resources[${i}].name must be a string`);
    if (typeof r.skillProfileId !== 'string')
      push(`resources[${i}].skillProfileId must be a string`);
  },
  sows: (s, i, push) => {
    if (typeof s.code !== 'string') push(`sows[${i}].code must be a string`);
    if (
      s.overrideValue !== undefined &&
      s.overrideValue !== null &&
      !validateMoney(s.overrideValue)
    ) {
      push(`sows[${i}].overrideValue must be null or a finite number >= 0`);
    }
    // Owner and term: optional, and refused on the same terms as db/wire.ts so
    // an imported file cannot carry into the store what the next save would 400.
    if (s.owner !== undefined && s.owner !== null && !isValidOwner(s.owner)) {
      push(
        `sows[${i}].owner must be null or a string of at most ${SOW_OWNER_MAX_LENGTH} characters`,
      );
    }
    const startOk = s.startDate === undefined || s.startDate === null || isIsoDate(s.startDate);
    const endOk = s.endDate === undefined || s.endDate === null || isIsoDate(s.endDate);
    if (!startOk) push(`sows[${i}].startDate must be null or a calendar date YYYY-MM-DD`);
    if (!endOk) push(`sows[${i}].endDate must be null or a calendar date YYYY-MM-DD`);
    if (
      startOk &&
      endOk &&
      !isTermOrdered(
        s.startDate as string | null | undefined,
        s.endDate as string | null | undefined,
      )
    ) {
      push(`sows[${i}].endDate must not be before startDate`);
    }
  },
  businessDayOverrides: (b, i, push) => {
    if (typeof b.monthKey !== 'string')
      push(`businessDayOverrides[${i}].monthKey must be a string`);
    if (!validateFte(b.businessDays)) {
      push(`businessDayOverrides[${i}].businessDays must be a finite number >= 0`);
    }
  },
  // Per entry. "Unique ignoring case" is across entries, so it is checked once
  // after the loop, in `projectNameDuplicates`.
  projectNames: (n, i, push) => {
    if (typeof n.id !== 'string') push(`projectNames[${i}].id must be a string`);
    if (typeof n.name !== 'string' || n.name.trim() === '') {
      push(`projectNames[${i}].name must be a non-empty string`);
    } else if (n.name !== n.name.trim()) {
      push(`projectNames[${i}].name must not start or end with whitespace`);
    }
  },
  // Per link. The cross-references (every projectId exists, no duplicate pair)
  // are checked once after the loop, in `planLinkProblems`.
  planLinks: (l, i, push) => {
    if (typeof l.projectId !== 'string') push(`planLinks[${i}].projectId must be a string`);
    if (typeof l.planId !== 'string' || l.planId === '') {
      push(`planLinks[${i}].planId must be a non-empty string`);
    } else if (l.planId !== l.planId.trim()) {
      push(`planLinks[${i}].planId must not start or end with whitespace`);
    }
  },
  // Per ruling. "Two tags are one tag ignoring case" is across entries, so it is
  // checked once after the loop, in `tagRuleDuplicates`. `projectName` is null
  // for "not project work"; it is not checked against `projects` or
  // `projectNames`, which are open: a rule to a vanished name is shown stale.
  tagRules: (r, i, push) => {
    if (typeof r.tag !== 'string' || r.tag === '') {
      push(`tagRules[${i}].tag must be a non-empty string`);
    } else if (r.tag !== r.tag.trim()) {
      push(`tagRules[${i}].tag must not start or end with whitespace`);
    } else if (r.tag !== normaliseProjectName(r.tag)) {
      push(`tagRules[${i}].tag must not contain runs of whitespace`);
    }
    if (r.projectName !== null) {
      if (typeof r.projectName !== 'string' || r.projectName === '') {
        push(`tagRules[${i}].projectName must be null or a non-empty string`);
      } else if (r.projectName !== r.projectName.trim()) {
        push(`tagRules[${i}].projectName must not start or end with whitespace`);
      }
    }
  },
  // Per entry. "Unique ignoring case" is across entries, so it is checked once after
  // the loop, in `burnArchiveDuplicates`.
  burnArchive: (b, i, push) => {
    if (typeof b.projectName !== 'string' || b.projectName === '') {
      push(`burnArchive[${i}].projectName must be a non-empty string`);
    } else if (b.projectName !== b.projectName.trim()) {
      push(`burnArchive[${i}].projectName must not start or end with whitespace`);
    } else if (b.projectName !== normaliseProjectName(b.projectName)) {
      push(`burnArchive[${i}].projectName must not contain runs of whitespace`);
    }
  },
};

/**
 * No project name may be archived twice, IGNORING CASE and runs of whitespace, for
 * the reason `tagRuleDuplicates` gives: the primary key only sees the exact text.
 */
function burnArchiveDuplicates(entries: unknown[], push: (m: string) => void): void {
  const firstAt = new Map<string, number>();
  entries.forEach((b: unknown, i: number) => {
    if (!isRecord(b) || typeof b.projectName !== 'string') return;
    const key = projectNameKey(b.projectName);
    const first = firstAt.get(key);
    if (first === undefined) firstAt.set(key, i);
    else
      push(
        `burnArchive[${i}].projectName repeats burnArchive[${first}].projectName, ignoring case`,
      );
  });
}

/**
 * No tag may be ruled on twice, IGNORING CASE and runs of whitespace: "PMO/SM"
 * and "pmo/sm" are one rule (`projectNameKey`). The database's primary key only
 * sees the exact text, so this is the app's rule and not a backstop; refused on
 * import because two rules for one tag leave the matcher guessing which wins.
 */
function tagRuleDuplicates(rules: unknown[], push: (m: string) => void): void {
  const firstAt = new Map<string, number>();
  rules.forEach((r: unknown, i: number) => {
    if (!isRecord(r) || typeof r.tag !== 'string') return;
    const key = projectNameKey(r.tag);
    const first = firstAt.get(key);
    if (first === undefined) firstAt.set(key, i);
    else push(`tagRules[${i}].tag repeats tagRules[${first}].tag, ignoring case`);
  });
}

/**
 * Every link must point at a project in the same file, and no pair may appear
 * twice.
 *
 * Refused on import because the database refuses both -- a foreign key on
 * `project_id` and the (project_id, plan_id) primary key, db/migrations/
 * 0008_plans.sql -- and an import that passes here and then 400s every
 * autosave is a session that can never save again. Skipped when `projects` is
 * not an array: that is already reported, and a second message adds nothing.
 */
function planLinkProblems(links: unknown[], projects: unknown, push: (m: string) => void): void {
  const ids = new Set<string>();
  if (Array.isArray(projects)) {
    for (const p of projects) if (isRecord(p) && typeof p.id === 'string') ids.add(p.id);
  }
  const seen = new Map<string, number>();
  links.forEach((l: unknown, i: number) => {
    if (!isRecord(l) || typeof l.projectId !== 'string' || typeof l.planId !== 'string') return;
    if (Array.isArray(projects) && !ids.has(l.projectId)) {
      push(`planLinks[${i}].projectId names a project that is not in this file`);
    }
    const key = JSON.stringify([l.projectId, l.planId]);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else push(`planLinks[${i}] repeats planLinks[${first}]`);
  });
}

/**
 * The project-name masterdata must not hold one name twice, IGNORING CASE.
 *
 * Refused on import rather than left to the database, because the database
 * refuses it too (a unique index on `lower(name)`, db/migrations/
 * 0007_project_name.sql) -- and an import that passes here and then 400s every
 * autosave is a session that can never save again. "Upload Hub" and "Upload
 * HUB" both standard would also make the list itself the drift it measures.
 */
function projectNameDuplicates(names: unknown[], push: (m: string) => void): void {
  const firstAt = new Map<string, number>();
  names.forEach((n: unknown, i: number) => {
    if (!isRecord(n) || typeof n.name !== 'string') return;
    const key = n.name.toLowerCase();
    const first = firstAt.get(key);
    if (first === undefined) firstAt.set(key, i);
    else push(`projectNames[${i}].name repeats projectNames[${first}].name, ignoring case`);
  });
}

export function validateAppState(raw: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!isRecord(raw)) {
    return { ok: false, errors: ['root is not an object'] };
  }

  if (typeof raw.schemaVersion !== 'number' || !Number.isFinite(raw.schemaVersion)) {
    errors.push('schemaVersion must be a number');
  }

  const period = raw.period;
  if (
    !isRecord(period) ||
    !Array.isArray(period.months) ||
    period.months.length !== 3 ||
    !period.months.every((m: unknown) => typeof m === 'string')
  ) {
    errors.push('period.months must be a length-3 string array');
  }

  if (
    !Array.isArray(raw.estimateMonths) ||
    raw.estimateMonths.length === 0 ||
    !raw.estimateMonths.every((m: unknown) => typeof m === 'string')
  ) {
    errors.push('estimateMonths must be a non-empty string array');
  }

  for (const key of APP_STATE_COLLECTIONS) {
    const value = raw[key];
    if (!Array.isArray(value)) {
      errors.push(`${key} must be an array`);
      continue;
    }
    const check = ELEMENT_CHECKS[key];
    if (!check) continue;
    value.forEach((item: unknown, i: number) => {
      if (!isRecord(item)) {
        errors.push(`${key}[${i}] must be an object`);
        return;
      }
      check(item, i, (m) => errors.push(m));
    });
  }

  if (Array.isArray(raw.projectNames)) {
    projectNameDuplicates(raw.projectNames, (m) => errors.push(m));
  }
  if (Array.isArray(raw.tagRules)) {
    tagRuleDuplicates(raw.tagRules, (m) => errors.push(m));
  }
  if (Array.isArray(raw.burnArchive)) {
    burnArchiveDuplicates(raw.burnArchive, (m) => errors.push(m));
  }
  if (Array.isArray(raw.planLinks)) {
    planLinkProblems(raw.planLinks, raw.projects, (m) => errors.push(m));
  }

  // Strictly positive: 0 would zero every burn figure (db/migrations/0009_delivery_settings.sql).
  const delivery = raw.deliveryConfig;
  if (!isRecord(delivery)) {
    errors.push('deliveryConfig must be an object');
  } else if (
    typeof delivery.mdPerSp !== 'number' ||
    !Number.isFinite(delivery.mdPerSp) ||
    delivery.mdPerSp <= 0
  ) {
    errors.push('deliveryConfig.mdPerSp must be a finite number > 0');
  }

  const rate = raw.rateConfig;
  if (!isRecord(rate)) {
    errors.push('rateConfig must be an object');
  } else {
    for (const key of RATE_NUMERIC_KEYS) {
      if (typeof rate[key] !== 'number' || !Number.isFinite(rate[key])) {
        errors.push(`rateConfig.${key} must be a finite number`);
      }
    }
    if (typeof rate.currency !== 'string') {
      errors.push('rateConfig.currency must be a string');
    }
  }

  if (Array.isArray(raw.projects)) {
    raw.projects.forEach((p: unknown, i: number) => {
      if (!isRecord(p)) {
        errors.push(`projects[${i}] must be an object`);
        return;
      }
      if (typeof p.descoped !== 'boolean') {
        errors.push(`projects[${i}].descoped must be a boolean`);
      }
      if (typeof p.description !== 'string') {
        errors.push(`projects[${i}].description must be a string`);
      }
      if (
        !isRecord(p.woByQuarter) ||
        !Object.values(p.woByQuarter).every((v) => typeof v === 'string')
      ) {
        errors.push(`projects[${i}].woByQuarter must be an object of string -> string`);
      }
      if (!FUNDING_SOURCES.includes(p.fundingSource as FundingSource)) {
        errors.push(`projects[${i}].fundingSource is invalid: ${String(p.fundingSource)}`);
      }
      if (
        !Array.isArray(p.estimateMonths) ||
        p.estimateMonths.length === 0 ||
        !p.estimateMonths.every((m: unknown) => typeof m === 'string')
      ) {
        errors.push(`projects[${i}].estimateMonths must be a non-empty string array`);
      }
      if (p.fundingSplit !== null) {
        if (!isRecord(p.fundingSplit)) {
          errors.push(`projects[${i}].fundingSplit must be null or an object`);
        } else {
          if (!FUNDING_SOURCES.includes(p.fundingSplit.secondarySource as FundingSource)) {
            errors.push(
              `projects[${i}].fundingSplit.secondarySource is invalid: ${String(p.fundingSplit.secondarySource)}`,
            );
          }
          const pct = p.fundingSplit.secondaryPct;
          if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
            errors.push(`projects[${i}].fundingSplit.secondaryPct must be a number in [0, 100]`);
          }
        }
      }
      if (p.clientEstimate !== null && !validateMoney(p.clientEstimate)) {
        errors.push(`projects[${i}].clientEstimate must be null or a finite number >= 0`);
      }
      if (p.creditWo !== null && typeof p.creditWo !== 'string') {
        errors.push(`projects[${i}].creditWo must be null or a string (WO code)`);
      }
      if (typeof p.archived !== 'boolean') {
        errors.push(`projects[${i}].archived must be a boolean`);
      }
      const rank = p.manualRank;
      if (!(rank === null || (typeof rank === 'number' && Number.isInteger(rank) && rank >= 0))) {
        errors.push(`projects[${i}].manualRank must be null or an integer >= 0`);
      }
    });
  }

  if (Array.isArray(raw.estimateRows)) {
    raw.estimateRows.forEach((r: unknown, i: number) => {
      if (!isRecord(r)) {
        errors.push(`estimateRows[${i}] must be an object`);
        return;
      }
      if (r.rateOverride !== null && !validateMoney(r.rateOverride)) {
        errors.push(`estimateRows[${i}].rateOverride must be null or a finite number >= 0`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}
