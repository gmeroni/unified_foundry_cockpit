import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { seedState } from '@/state/seed';
import { computeCost } from '@/engine/cost';
import { deriveOfficialContract } from '@/derive/contractOfficial';
import { csvText } from '@/lib/exportCsv';
import { buildContractModel } from './contractModel';
import { contractCsvRows, contractQuarterLabel } from './contractCsv';

function pricedModel() {
  const seed = seedState();
  const state: AppState = {
    ...seed,
    projects: seed.projects.map((p, i) => ({ ...p, clientEstimate: 100_000 + i * 12_345.67 })),
  };
  const cost = computeCost(state);
  return buildContractModel({
    projects: state.projects,
    official: deriveOfficialContract(state, cost),
    cost,
    knownWoCodes: new Set(state.sows.map((s) => s.code)),
    sows: state.sows,
    today: '2026-08-01',
  });
}

const num = (c: unknown): number => Number(c);

describe('contractCsvRows', () => {
  const m = pricedModel();
  const rows = contractCsvRows(m);
  const of = (section: string) => rows.filter((r) => r[0] === section);

  it('the figures are the model figures and are not zero', () => {
    expect(m.portfolio).toBeGreaterThan(0);
    const total = of('Portfolio')[0];
    expect(num(total[4])).toBeCloseTo(m.portfolio, 6);
  });
  it('quarter rows foot to the portfolio, and so do year rows', () => {
    const sum = (rs: unknown[][], col: number) => rs.reduce((s, r) => s + num(r[col]), 0);
    expect(sum(of('Quarter'), 4)).toBeCloseTo(m.portfolio, 4);
    expect(sum(of('Year'), 4)).toBeCloseTo(m.portfolio, 4);
    expect(sum(of('Quarter'), 2)).toBeCloseTo(m.contracted, 4);
  });
  it('serialises with a BOM and dot decimals', () => {
    const text = csvText(rows);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).not.toMatch(/\d\.\d+\.\d/);
    expect(contractQuarterLabel(m)).toMatch(/^Q\d\.\d\d/);
  });
});
