import { describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import { describeSowReferences, sowReferences } from './sowReferences';

type P = Pick<Project, 'id' | 'name' | 'archived' | 'woByQuarter' | 'creditWo'>;

const p = (over: Partial<P> & Pick<P, 'id'>): P => ({
  name: over.id,
  archived: false,
  woByQuarter: {},
  creditWo: null,
  ...over,
});

describe('sowReferences', () => {
  it('counts every reference the foreign keys count, not just live contracts', () => {
    const refs = sowReferences(
      [
        p({ id: 'live', woByQuarter: { 'Q3.26': 'WO07', 'Q4.26': 'WO07', 'Q1.27': 'WO08' } }),
        // Archived: out of every figure, still a project_wo row.
        p({ id: 'shelved', archived: true, woByQuarter: { 'Q2.26': 'WO07' } }),
        // A descoped credit is project.credit_wo, the second foreign key.
        p({ id: 'credit', creditWo: 'WO07' }),
        p({ id: 'other', woByQuarter: { 'Q3.26': 'WO08' } }),
      ],
      'WO07',
    );
    expect(refs).toEqual([
      {
        projectId: 'live',
        name: 'live',
        archived: false,
        quarters: ['Q3.26', 'Q4.26'],
        credit: false,
      },
      { projectId: 'shelved', name: 'shelved', archived: true, quarters: ['Q2.26'], credit: false },
      { projectId: 'credit', name: 'credit', archived: false, quarters: [], credit: true },
    ]);
  });

  it('is empty for a code nothing names', () => {
    expect(sowReferences([p({ id: 'a', woByQuarter: { 'Q3.26': 'WO08' } })], 'WO07')).toEqual([]);
  });
});

describe('describeSowReferences', () => {
  const ref = (name: string, over: Partial<ReturnType<typeof sowReferences>[number]> = {}) => ({
    projectId: name,
    name,
    archived: false,
    quarters: ['Q3.26'],
    credit: false,
    ...over,
  });

  it('is undefined when nothing names the code', () => {
    expect(describeSowReferences([])).toBeUndefined();
  });

  it('says how each project names it', () => {
    expect(describeSowReferences([ref('Ember')])).toBe('Ember (Q3.26)');
    expect(
      describeSowReferences([
        ref('Ember', { quarters: ['Q3.26', 'Q4.26'] }),
        ref('Cinder', { archived: true, quarters: [], credit: true }),
      ]),
    ).toBe('Ember (Q3.26, Q4.26) and Cinder (archived; credit)');
  });

  it('names three and counts the rest', () => {
    expect(describeSowReferences(['A', 'B', 'C', 'D', 'E'].map((n) => ref(n)))).toBe(
      'A (Q3.26), B (Q3.26), C (Q3.26) and 2 more',
    );
  });
});
