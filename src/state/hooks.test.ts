import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { seedState } from '../domain/defaults';
import {
  gapBySkillMonth,
  gapBySkillQuarter,
  orderedQuarterKeys,
  quarterFinancials,
} from '../engine';
import { useStore } from './store';
import {
  useGapBySkillMonth,
  useGapBySkillQuarter,
  useOrderedQuarters,
  useQuarterFinancials,
} from './hooks';

function seedWithData() {
  const state = seedState();
  const skill = state.skillProfiles[0].id;
  state.projects.push({
    id: 'p1',
    name: 'P1',
    priced: true,
    startMonth: '2026-01',
    endMonth: '2026-03',
  });
  state.demandLines.push({
    id: 'd1',
    projectId: 'p1',
    skillProfileId: skill,
    monthKey: '2026-01',
    fte: 2,
    demandClass: 'Baseline',
  });
  state.quarterCommitments.push({ quarterKey: '2026-01', committed: 500000 });
  useStore.setState({ data: state });
  return state;
}

describe('selector hooks', () => {
  beforeEach(() => {
    seedWithData();
  });

  it('useOrderedQuarters matches the engine on data', () => {
    const data = useStore.getState().data;
    const { result } = renderHook(() => useOrderedQuarters());
    expect(result.current).toEqual(orderedQuarterKeys(data));
  });

  it('useQuarterFinancials matches the engine on data', () => {
    const data = useStore.getState().data;
    const { result } = renderHook(() => useQuarterFinancials());
    expect(result.current).toEqual(quarterFinancials(data));
  });

  it('useGapBySkillMonth matches the engine on data', () => {
    const data = useStore.getState().data;
    const { result } = renderHook(() => useGapBySkillMonth());
    expect(result.current).toEqual(gapBySkillMonth(data));
  });

  it('useGapBySkillQuarter matches the engine on data', () => {
    const data = useStore.getState().data;
    const { result } = renderHook(() => useGapBySkillQuarter());
    expect(result.current).toEqual(gapBySkillQuarter(data));
  });
});
