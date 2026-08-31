// Shape validation for AppState. Every check is defensive and NEVER throws;
// problems are accumulated as human-readable strings. This is the gate that
// migrated / imported data must pass before it is accepted into the store.

import type { FundingSource } from '../domain/types';
import { FUNDING_SOURCES } from '../domain/period';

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

const ARRAY_KEYS = [
  'skillProfiles',
  'resources',
  'allocations',
  'projects',
  'estimateRows',
  'estimates',
  'sows',
  'businessDayOverrides',
] as const;

const RATE_NUMERIC_KEYS = [
  'baselineThresholdMD',
  'baselineRate',
  'flexSimpleRate',
  'flexPremiumRate',
  'newFlexSimpleRate',
  'newFlexPremiumRate',
] as const;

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

  for (const key of ARRAY_KEYS) {
    if (!Array.isArray(raw[key])) {
      errors.push(`${key} must be an array`);
    }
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
      if (!isRecord(p.woByQuarter) || !Object.values(p.woByQuarter).every((v) => typeof v === 'string')) {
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
