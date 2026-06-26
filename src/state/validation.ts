import type { AppState } from '../domain/types';

/** Result of a single-scalar validator. */
export interface ScalarValidation {
  ok: boolean;
  value?: number;
  error?: string;
}

/** Result of the whole-state shape validator. */
export interface ShapeValidation {
  ok: boolean;
  errors: string[];
}

/** A finite JS number that is neither NaN nor ±Infinity. */
function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/**
 * Allocation percentage: an integer in the closed range 0..100.
 *
 * Rejects strings, NaN, fractional values, and out-of-range numbers.
 */
export function validatePct(n: unknown): ScalarValidation {
  if (!isFiniteNumber(n)) {
    return { ok: false, error: 'Percentage must be a number.' };
  }
  if (!Number.isInteger(n)) {
    return { ok: false, error: 'Percentage must be a whole number.' };
  }
  if (n < 0 || n > 100) {
    return { ok: false, error: 'Percentage must be between 0 and 100.' };
  }
  return { ok: true, value: n };
}

/**
 * Demand FTE: a finite number greater than or equal to 0. Fractions allowed.
 */
export function validateFte(n: unknown): ScalarValidation {
  if (!isFiniteNumber(n)) {
    return { ok: false, error: 'FTE must be a number.' };
  }
  if (n < 0) {
    return { ok: false, error: 'FTE cannot be negative.' };
  }
  return { ok: true, value: n };
}

/**
 * Monetary amount: a finite number greater than or equal to 0. Fractions allowed.
 */
export function validateMoney(n: unknown): ScalarValidation {
  if (!isFiniteNumber(n)) {
    return { ok: false, error: 'Amount must be a number.' };
  }
  if (n < 0) {
    return { ok: false, error: 'Amount cannot be negative.' };
  }
  return { ok: true, value: n };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Required top-level array fields on AppState. */
const REQUIRED_ARRAYS: ReadonlyArray<keyof AppState> = [
  'skillProfiles',
  'businessDayOverrides',
  'resources',
  'allocations',
  'sows',
  'projects',
  'demandLines',
  'quarterCommitments',
];

/**
 * Structural validation for imported/loaded state. Collects every problem as a
 * human-readable string rather than throwing, so callers can surface all issues
 * at once. Does not mutate `raw`.
 */
export function validateAppState(raw: unknown): ShapeValidation {
  const errors: string[] = [];

  if (!isObject(raw)) {
    return { ok: false, errors: ['State must be an object.'] };
  }

  if (typeof raw.schemaVersion !== 'number') {
    errors.push('schemaVersion must be a number.');
  }

  for (const key of REQUIRED_ARRAYS) {
    if (!Array.isArray(raw[key])) {
      errors.push(`${key} must be an array.`);
    }
  }

  // rateCard: 3 numeric rates + currency string
  const rateCard = raw.rateCard;
  if (!isObject(rateCard)) {
    errors.push('rateCard must be an object.');
  } else {
    for (const rate of ['baselinePerDay', 'flexStandardPerDay', 'flexPremiumPerDay'] as const) {
      if (!isFiniteNumber(rateCard[rate])) {
        errors.push(`rateCard.${rate} must be a number.`);
      }
    }
    if (typeof rateCard.currency !== 'string') {
      errors.push('rateCard.currency must be a string.');
    }
  }

  // fiscalConfig.fyStartMonth in 1..12
  const fiscalConfig = raw.fiscalConfig;
  if (!isObject(fiscalConfig)) {
    errors.push('fiscalConfig must be an object.');
  } else {
    const fy = fiscalConfig.fyStartMonth;
    if (!isFiniteNumber(fy) || !Number.isInteger(fy) || fy < 1 || fy > 12) {
      errors.push('fiscalConfig.fyStartMonth must be an integer between 1 and 12.');
    }
  }

  return { ok: errors.length === 0, errors };
}
