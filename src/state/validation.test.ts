import { seedState } from '../domain/defaults';
import {
  validateAppState,
  validateFte,
  validateMoney,
  validatePct,
} from './validation';

describe('validatePct', () => {
  it('accepts integers 0..100', () => {
    expect(validatePct(0)).toEqual({ ok: true, value: 0 });
    expect(validatePct(50)).toEqual({ ok: true, value: 50 });
    expect(validatePct(100)).toEqual({ ok: true, value: 100 });
  });

  it('rejects out-of-range values', () => {
    expect(validatePct(150).ok).toBe(false);
    expect(validatePct(-1).ok).toBe(false);
  });

  it('rejects non-integers', () => {
    expect(validatePct(50.5).ok).toBe(false);
  });

  it('rejects NaN and strings', () => {
    expect(validatePct(NaN).ok).toBe(false);
    expect(validatePct('50').ok).toBe(false);
  });
});

describe('validateFte', () => {
  it('accepts non-negative numbers including fractions', () => {
    expect(validateFte(0)).toEqual({ ok: true, value: 0 });
    expect(validateFte(1.5)).toEqual({ ok: true, value: 1.5 });
  });

  it('rejects negatives and NaN', () => {
    expect(validateFte(-0.1).ok).toBe(false);
    expect(validateFte(NaN).ok).toBe(false);
    expect(validateFte(Infinity).ok).toBe(false);
    expect(validateFte('1').ok).toBe(false);
  });
});

describe('validateMoney', () => {
  it('accepts non-negative numbers', () => {
    expect(validateMoney(0)).toEqual({ ok: true, value: 0 });
    expect(validateMoney(1234.56)).toEqual({ ok: true, value: 1234.56 });
  });

  it('rejects negatives and NaN', () => {
    expect(validateMoney(-1).ok).toBe(false);
    expect(validateMoney(NaN).ok).toBe(false);
    expect(validateMoney('1').ok).toBe(false);
  });
});

describe('validateAppState', () => {
  it('accepts seedState()', () => {
    const res = validateAppState(seedState());
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('rejects a malformed object and collects errors', () => {
    const res = validateAppState({ schemaVersion: 'nope', skillProfiles: 'x' });
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects a non-object', () => {
    expect(validateAppState(null).ok).toBe(false);
    expect(validateAppState(42).ok).toBe(false);
  });

  it('rejects out-of-range fyStartMonth', () => {
    const bad = seedState();
    bad.fiscalConfig.fyStartMonth = 13;
    const res = validateAppState(bad);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('fyStartMonth'))).toBe(true);
  });

  it('rejects a rateCard missing a numeric rate', () => {
    const bad = seedState() as unknown as Record<string, unknown>;
    (bad.rateCard as Record<string, unknown>).baselinePerDay = 'free';
    const res = validateAppState(bad);
    expect(res.ok).toBe(false);
  });
});
