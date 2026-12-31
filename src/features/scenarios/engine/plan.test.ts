import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { seedState } from '@/state/seed';
import {
  NOT_PLAN_FIELDS,
  PLAN_FIELDS,
  canon,
  copyPlan,
  fnv1a64,
  planContent,
  planFingerprint,
  sameValue,
} from './plan';

describe('plan fields', () => {
  it('splits every AppState field into plan content or not, exactly once', () => {
    const state = seedState();
    const all = Object.keys(state).sort();
    const split = [...PLAN_FIELDS, ...Object.keys(NOT_PLAN_FIELDS)].sort();
    expect(split).toEqual(all);
    expect(new Set(split).size).toBe(split.length);
  });

  it('planContent carries the plan fields and nothing else', () => {
    const state = seedState();
    const content = planContent(state);
    expect(Object.keys(content).sort()).toEqual([...PLAN_FIELDS].sort());
    expect(content.projects).toBe(state.projects);
  });
});

describe('canon / sameValue', () => {
  it('ignores key order', () => {
    expect(canon({ a: 1, b: { c: 2, d: 3 } })).toBe(canon({ b: { d: 3, c: 2 }, a: 1 }));
  });

  it('treats null and absent as equal, the store and the browser disagree on them', () => {
    expect(sameValue({ a: 1, label: null }, { a: 1 })).toBe(true);
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue({ a: 1, label: 'x' }, { a: 1 })).toBe(false);
  });

  it('keeps array order', () => {
    expect(sameValue([1, 2], [2, 1])).toBe(false);
  });

  it('tells values of different types apart', () => {
    expect(sameValue(1, '1')).toBe(false);
    expect(sameValue(0, undefined)).toBe(false);
    expect(sameValue(false, undefined)).toBe(false);
  });
});

describe('fnv1a64', () => {
  it('is the FNV-1a offset basis for the empty string', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
  });

  it('is 16 hex digits, deterministic, and moves on one character', () => {
    expect(fnv1a64('scenario')).toMatch(/^[0-9a-f]{16}$/);
    expect(fnv1a64('scenario')).toBe(fnv1a64('scenario'));
    expect(fnv1a64('scenario')).not.toBe(fnv1a64('scenariO'));
  });

  it('separates code units above 0xFF that share a low byte', () => {
    expect(fnv1a64('\u0141')).not.toBe(fnv1a64('\u0241'));
  });
});

describe('planFingerprint', () => {
  const base = () => seedState();

  it('is stable for the same plan and for a copy of it', () => {
    const s = base();
    expect(planFingerprint(s)).toBe(planFingerprint(base()));
    expect(planFingerprint(copyPlan(s))).toBe(planFingerprint(s));
  });

  it('ignores the order of the sparse collections', () => {
    const s = base();
    const t: AppState = {
      ...s,
      allocations: [...s.allocations].reverse(),
      estimates: [...s.estimates].reverse(),
      resourceQuarters: [...s.resourceQuarters].reverse(),
      businessDayOverrides: [...s.businessDayOverrides].reverse(),
    };
    expect(planFingerprint(t)).toBe(planFingerprint(s));
  });

  it('moves on a reorder of an ordered list, as the write scope counts one', () => {
    const s = base();
    expect(planFingerprint({ ...s, projects: [...s.projects].reverse() })).not.toBe(
      planFingerprint(s),
    );
  });

  it('moves on any content change', () => {
    const s = base();
    const fp = planFingerprint(s);
    const cell = { ...s.estimates[0]!, fte: s.estimates[0]!.fte + 0.5 };
    expect(planFingerprint({ ...s, estimates: [cell, ...s.estimates.slice(1)] })).not.toBe(fp);
    expect(
      planFingerprint({
        ...s,
        rateConfig: { ...s.rateConfig, baselineRate: s.rateConfig.baselineRate + 1 },
      }),
    ).not.toBe(fp);
    expect(planFingerprint({ ...s, period: { ...s.period, label: 'Q9.99' } })).not.toBe(fp);
  });

  it('ignores what is not plan content: meta, version, the horizon cache, Monitor fields', () => {
    const s = base();
    const t: AppState = {
      ...s,
      schemaVersion: s.schemaVersion + 1,
      meta: { ...s.meta, updatedAt: '2099-01-01T00:00:00.000Z' },
      estimateMonths: ['2030-01'],
      planLinks: [
        { projectId: 'prj-01', planKey: 'x' } as unknown as AppState['planLinks'][number],
      ],
      tagRules: [],
      burnArchive: [],
      deliveryConfig: { ...s.deliveryConfig },
    };
    expect(planFingerprint(t)).toBe(planFingerprint(s));
  });
});

describe('copyPlan', () => {
  it('is equal and detached', () => {
    const s = seedState();
    const c = copyPlan(s);
    expect(c).toEqual(s);
    c.projects[0]!.name = 'changed';
    expect(s.projects[0]!.name).not.toBe('changed');
  });
});
